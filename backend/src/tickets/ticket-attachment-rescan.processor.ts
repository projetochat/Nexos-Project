import { Inject, Injectable } from "@nestjs/common";
import { createHash } from "node:crypto";
import { PrismaService } from "../prisma/prisma.service";
import { FileStorageProvider } from "./storage/file-storage.provider";
import { AttachmentSecurityScanner, AttachmentScanException } from "./attachment-security-scanner";
import { TicketEventOutbox } from "./ticket-event.outbox";
import { isTicketObjectKey } from "./ticket-file-ownership";
export const TICKET_ATTACHMENT_SCAN_REQUESTED = "ticket.attachment.scan.requested";
/** Persistent bounded retry prevents unavailable/missing objects from starving other held files. */
@Injectable()
export class TicketAttachmentRescanProcessor {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(FileStorageProvider) private readonly storage: FileStorageProvider,
    @Inject(AttachmentSecurityScanner) private readonly scanner: AttachmentSecurityScanner,
    @Inject(TicketEventOutbox) private readonly events: TicketEventOutbox,
  ) {}
  private async prepare(limit: number) {
    const candidates = await this.prisma.$queryRaw<Array<{ id: string; tenantId: string }>>`
      SELECT a.id, a."tenantId" FROM ticket_attachments a
      WHERE a.status = 'READY' AND a."deletedAt" IS NULL
        AND (a."scanStatus" = 'NOT_SCANNED' OR (a."scanStatus" = 'CLEAN' AND a.checksum IS NULL))
        AND NOT EXISTS (SELECT 1 FROM outbox_events e WHERE e."tenantId"=a."tenantId" AND e.type=${TICKET_ATTACHMENT_SCAN_REQUESTED} AND e."aggregateId"='tickets:attachment-scan:' || a.id)
      ORDER BY a."createdAt",a.id LIMIT ${limit}`;
    if (candidates.length)
      await this.prisma.outboxEvent.createMany({
        data: candidates.map((a) => ({
          tenantId: a.tenantId,
          type: TICKET_ATTACHMENT_SCAN_REQUESTED,
          aggregateId: `tickets:attachment-scan:${a.id}`,
          payload: { version: 1, attachmentId: a.id },
        })),
        skipDuplicates: true,
      });
  }
  async processPending(limit = 5, signal?: AbortSignal) {
    await this.prepare(100);
    await this.prisma.outboxEvent.updateMany({
      where: {
        type: TICKET_ATTACHMENT_SCAN_REQUESTED,
        status: "PROCESSING",
        processingAt: { lt: new Date(Date.now() - 300000) },
      },
      data: {
        status: "PENDING",
        processingAt: null,
        lastError: "INTERRUPTED_ATTACHMENT_INSPECTION",
      },
    });
    const jobs = await this.prisma.outboxEvent.findMany({
      where: {
        type: TICKET_ATTACHMENT_SCAN_REQUESTED,
        attempts: { lt: 25 },
        OR: [
          { status: "PENDING" },
          { status: "FAILED", updatedAt: { lte: new Date(Date.now() - 60000) } },
        ],
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: limit,
    });
    let processed = 0;
    for (const job of jobs) {
      if (signal?.aborted) break;
      const lease = new Date();
      const claimed = await this.prisma.outboxEvent.updateMany({
        where: {
          id: job.id,
          type: TICKET_ATTACHMENT_SCAN_REQUESTED,
          status: { in: ["PENDING", "FAILED"] },
          attempts: { lt: 25 },
        },
        data: { status: "PROCESSING", processingAt: lease, attempts: { increment: 1 } },
      });
      if (claimed.count !== 1) continue;
      const own = {
        id: job.id,
        type: TICKET_ATTACHMENT_SCAN_REQUESTED,
        status: "PROCESSING" as const,
        processingAt: lease,
      };
      try {
        const payload = job.payload as { version?: number; attachmentId?: string } | null;
        if (payload?.version !== 1 || typeof payload.attachmentId !== "string")
          throw Error("Invalid inspection intent");
        const attachment = await this.prisma.ticketAttachment.findFirst({
          where: {
            id: payload.attachmentId,
            tenantId: job.tenantId,
            status: "READY",
            deletedAt: null,
          },
          select: {
            id: true,
            tenantId: true,
            ticketId: true,
            status: true,
            scanStatus: true,
            checksum: true,
            objectKey: true,
            sizeBytes: true,
            createdAt: true,
            deletedAt: true,
          },
        });
        if (
          !attachment ||
          attachment.scanStatus === "BLOCKED" ||
          (attachment.scanStatus === "CLEAN" && attachment.checksum)
        ) {
          await this.prisma.outboxEvent.updateMany({
            where: own,
            data: {
              status: "PROCESSED",
              processedAt: new Date(),
              processingAt: null,
              lastError: "OBSOLETE_INSPECTION",
            },
          });
          continue;
        }
        let verdict: "CLEAN" | "BLOCKED" = "BLOCKED",
          checksum: string | null = null,
          reason = "INSPECTION";
        try {
          if (!isTicketObjectKey(attachment.objectKey, attachment.tenantId, attachment.ticketId))
            reason = "OBJECT_SCOPE_INVALID";
          else {
            const stored = await this.storage.getDownloadObject(attachment.objectKey);
            checksum = createHash("sha256").update(stored.body).digest("hex");
            if (
              stored.body.length !== attachment.sizeBytes ||
              (attachment.checksum && attachment.checksum !== checksum)
            )
              reason = "CHECKSUM_MISMATCH";
            else {
              verdict = await this.scanner.scan(stored.body, signal);
              if (verdict !== "CLEAN") throw new AttachmentScanException("NOT_SCANNED");
            }
          }
        } catch (error) {
          if (!(error instanceof AttachmentScanException) || error.scanStatus !== "BLOCKED")
            throw error;
        }
        if (signal?.aborted) throw Error("Inspection interrupted");
        const completed = await this.prisma.$transaction(async (tx) => {
          // Claim completion is atomic with metadata/history. Stale workers cannot publish a verdict.
          const completed = await tx.outboxEvent.updateMany({
            where: own,
            data: {
              status: "PROCESSED",
              processedAt: new Date(),
              processingAt: null,
              lastError: null,
            },
          });
          if (completed.count !== 1) return false;
          const updated = await tx.ticketAttachment.updateMany({
            where: {
              id: attachment.id,
              tenantId: job.tenantId,
              status: "READY",
              deletedAt: null,
              objectKey: attachment.objectKey,
              sizeBytes: attachment.sizeBytes,
              ...(verdict === "CLEAN"
                ? { scanStatus: attachment.scanStatus, checksum: attachment.checksum }
                : { scanStatus: { not: "BLOCKED" } }),
            },
            data: { scanStatus: verdict, ...(verdict === "CLEAN" ? { checksum } : {}) },
          });
          if (updated.count === 1) {
            await tx.ticketHistory.create({
              data: {
                tenantId: job.tenantId,
                ticketId: attachment.ticketId,
                actorMembershipId: null,
                event: "attachment.security.scanned",
                fromValue: null,
                toValue: verdict,
                metadata: {
                  attachmentId: attachment.id,
                  checksum,
                  reason,
                  selectionScanStatus: attachment.scanStatus,
                },
              },
              select: { id: true },
            });
            await this.events.record(tx, "publishTicketUpdated", {
              tenantId: job.tenantId,
              ticketId: attachment.ticketId,
              reason: "attachment.security.scanned",
            });
          }
          return true;
        });
        if (completed) processed++;
      } catch {
        await this.prisma.outboxEvent.updateMany({
          where: own,
          data: {
            status: "FAILED",
            processingAt: null,
            lastError: "ATTACHMENT_INSPECTION_UNRESOLVED",
          },
        });
      }
    }
    return { scanned: jobs.length, processed };
  }
}
