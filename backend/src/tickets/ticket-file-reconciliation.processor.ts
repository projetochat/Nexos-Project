import { Inject, Injectable, Logger } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { PrismaService } from "../prisma/prisma.service";
import { TICKET_ATTACHMENT_CLEANUP_REQUESTED } from "./ticket-attachment-cleanup.processor";
import { isTicketObjectKey, ticketCleanupPayload } from "./ticket-file-ownership";
const STAGING = "ticket.attachments.staging.v1";
/** Explicit opt-in reconciliation; fencing is valid only after compatible writers own the domain. */
@Injectable()
export class TicketFileReconciliationProcessor {
  private stageAfter?: { createdAt: Date; id: string };
  private pendingAfter?: { createdAt: Date; id: string };
  private after(cursor?: { createdAt: Date; id: string }) {
    return cursor
      ? {
          OR: [
            { createdAt: { gt: cursor.createdAt } },
            { createdAt: cursor.createdAt, id: { gt: cursor.id } },
          ],
        }
      : {};
  }
  private readonly logger = new Logger(TicketFileReconciliationProcessor.name);
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}
  private cleanup(
    tx: Pick<PrismaService, "outboxEvent">,
    tenantId: string,
    ticketId: string,
    keys: string[],
    identity: string,
  ) {
    if (keys.some((key) => !isTicketObjectKey(key, tenantId, ticketId)))
      throw Error("Invalid fenced file scope");
    const payload = ticketCleanupPayload(ticketId, keys);
    return tx.outboxEvent.upsert({
      where: {
        tenantId_type_aggregateId: {
          tenantId,
          type: TICKET_ATTACHMENT_CLEANUP_REQUESTED,
          aggregateId: `tickets:provisional:${identity}`,
        },
      },
      create: {
        tenantId,
        type: TICKET_ATTACHMENT_CLEANUP_REQUESTED,
        aggregateId: `tickets:provisional:${identity}`,
        payload,
      },
      update: {
        status: "PENDING",
        processingAt: null,
        processedAt: null,
        attempts: 0,
        lastError: null,
        payload,
      },
    });
  }
  async processPending(limit = 25) {
    const stages = await this.prisma.outboxEvent.findMany({
      where: {
        ...this.after(this.stageAfter),
        type: STAGING,
        status: "PROCESSING",
        lastError: null,
        processingAt: { lt: new Date(Date.now() - 300000) },
        payload: { path: ["fencing"], equals: "ticket-files-v1" },
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: limit,
    });
    this.stageAfter = stages.length
      ? { createdAt: stages[stages.length - 1].createdAt, id: stages[stages.length - 1].id }
      : undefined;
    for (const stage of stages) {
      try {
        const p = stage.payload as {
          ticketId?: unknown;
          objectKeys?: unknown;
          fencing?: unknown;
        } | null;
        if (
          !p ||
          typeof p.ticketId !== "string" ||
          !Array.isArray(p.objectKeys) ||
          p.objectKeys.some((key) => !isTicketObjectKey(key, stage.tenantId, p.ticketId as string))
        ) {
          await this.prisma.outboxEvent.updateMany({
            where: {
              id: stage.id,
              status: "PROCESSING",
              processingAt: stage.processingAt,
              lastError: null,
            },
            data: {
              status: "FAILED",
              processingAt: null,
              lastError: "STAGING_SCOPE_INVALID_MANUAL_REVIEW",
            },
          });
          continue;
        }
        await this.prisma.$transaction(async (tx) => {
          const fenced = await tx.outboxEvent.updateMany({
            where: {
              id: stage.id,
              type: STAGING,
              status: "PROCESSING",
              lastError: null,
              processingAt: { lt: new Date(Date.now() - 300000) },
            },
            data: {
              status: "PROCESSED",
              processingAt: null,
              processedAt: new Date(),
              lastError: "STAGING_FENCED_WATCH",
            },
          });
          if (fenced.count !== 1) return;
          // A committed domain record always wins; never clean a confirmed creation.
          if (
            await tx.ticket.findFirst({
              where: { id: p.ticketId as string, tenantId: stage.tenantId },
              select: { id: true },
            })
          )
            return;
          await this.cleanup(
            tx as never,
            stage.tenantId,
            p.ticketId as string,
            p.objectKeys as string[],
            p.ticketId as string,
          );
        });
      } catch {
        this.logger.warn({
          event: "ticket.files.staging.reconciliation.unresolved",
          eventId: stage.id,
        });
      }
    }
    const pending = await this.prisma.ticketAttachment.findMany({
      where: {
        ...this.after(this.pendingAfter),
        status: "PENDING",
        deletedAt: null,
        createdAt: { lt: new Date(Date.now() - 300000) },
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: limit,
      select: { id: true, tenantId: true, ticketId: true, objectKey: true, createdAt: true },
    });
    this.pendingAfter = pending.length
      ? { createdAt: pending[pending.length - 1].createdAt, id: pending[pending.length - 1].id }
      : undefined;
    for (const file of pending) {
      try {
        const validScope = isTicketObjectKey(file.objectKey, file.tenantId, file.ticketId);
        await this.prisma.$transaction(async (tx) => {
          const fenced = await tx.ticketAttachment.updateMany({
            where: { id: file.id, tenantId: file.tenantId, status: "PENDING", deletedAt: null },
            data: { status: "REJECTED", deletedAt: new Date() },
          });
          if (fenced.count !== 1) return;
          await tx.ticketHistory.create({
            data: {
              tenantId: file.tenantId,
              ticketId: file.ticketId,
              actorMembershipId: null,
              event: validScope
                ? "attachment.upload.interrupted"
                : "attachment.upload.scope.invalid",
              fromValue: "PENDING",
              toValue: "REJECTED",
              metadata: { attachmentId: file.id },
            },
            select: { id: true },
          });
          if (validScope)
            await this.cleanup(
              tx as never,
              file.tenantId,
              file.ticketId,
              [file.objectKey],
              `attachment:${file.id}`,
            );
        });
      } catch {
        this.logger.warn({
          event: "ticket.files.upload.reconciliation.unresolved",
          attachmentId: file.id,
        });
      }
    }
    // Cleanup is not a storage fence. Keep tombstones and resweep even terminal
    // intents: an old writer may finish IO after the first deletion and then die.
    // These watches must not be purged merely by age; release requires writer drain.
    const watches = await this.prisma.outboxEvent.findMany({
      where: {
        type: TICKET_ATTACHMENT_CLEANUP_REQUESTED,
        OR: [
          { status: "PROCESSED", processedAt: { lt: new Date(Date.now() - 60000) } },
          {
            status: "FAILED",
            attempts: { gte: 25 },
            updatedAt: { lt: new Date(Date.now() - 300000) },
          },
        ],
        payload: { path: ["watch"], equals: true },
      },
      orderBy: [{ processedAt: "asc" }, { id: "asc" }],
      take: limit,
    });
    for (const watch of watches) {
      const p = watch.payload;
      if (!p || typeof p !== "object" || Array.isArray(p)) continue;
      await this.prisma.outboxEvent.updateMany({
        where: {
          id: watch.id,
          status: watch.status,
          processedAt: watch.processedAt,
          updatedAt: watch.updatedAt,
        },
        data: {
          status: "PENDING",
          processedAt: null,
          processingAt: null,
          attempts: 0,
          lastError: null,
          payload: { ...p, cleanupGeneration: randomUUID() },
        },
      });
    }
    return { stages: stages.length, pending: pending.length, watches: watches.length };
  }
}
