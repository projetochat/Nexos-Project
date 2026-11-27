import { isTicketObjectKey } from "./ticket-file-ownership";
import { Inject, Injectable, Logger } from "@nestjs/common";
import { OutboxEventStatus, Prisma } from "../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
import { FileStorageProvider } from "./storage/file-storage.provider";

export const TICKET_ATTACHMENT_CLEANUP_REQUESTED = "ticket.attachments.cleanup.requested";
const MAX_ATTEMPTS = 25;
const PROCESSING_LEASE_MS = 5 * 60_000;

/** Explicit processing only. Importing this provider never starts a polling loop. */
@Injectable()
export class TicketAttachmentCleanupProcessor {
  protected readonly logger = new Logger("TicketAttachmentCleanupService");
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(FileStorageProvider) private readonly storage: FileStorageProvider,
  ) {}

  async process(eventId: string) {
    const lease = new Date();
    const claimed = await this.prisma.outboxEvent.updateMany({
      where: {
        id: eventId,
        type: TICKET_ATTACHMENT_CLEANUP_REQUESTED,
        OR: [
          { status: OutboxEventStatus.PENDING },
          { status: OutboxEventStatus.FAILED, attempts: { lt: MAX_ATTEMPTS } },
        ],
      },
      data: {
        status: OutboxEventStatus.PROCESSING,
        processingAt: lease,
        attempts: { increment: 1 },
      },
    });
    if (claimed.count !== 1) return false;
    const event = await this.prisma.outboxEvent.findUnique({ where: { id: eventId } });
    if (
      !event ||
      event.status !== OutboxEventStatus.PROCESSING ||
      event.processingAt?.getTime() !== lease.getTime()
    )
      return false;
    const own = {
      id: event.id,
      type: TICKET_ATTACHMENT_CLEANUP_REQUESTED,
      status: OutboxEventStatus.PROCESSING,
      processingAt: lease,
      payload: {
        equals: event.payload === null ? Prisma.JsonNull : (event.payload as Prisma.InputJsonValue),
      },
    };
    try {
      const objectKeys = cleanupObjectKeys(event.tenantId, event.payload);
      for (const objectKey of objectKeys) await this.storage.deleteObject(objectKey);
      const completed = await this.prisma.outboxEvent.updateMany({
        where: own,
        data: {
          status: OutboxEventStatus.PROCESSED,
          processedAt: new Date(),
          processingAt: null,
          lastError: null,
        },
      });
      return completed.count === 1;
    } catch (error) {
      await this.prisma.outboxEvent.updateMany({
        where: own,
        data: {
          status: OutboxEventStatus.FAILED,
          processingAt: null,
          lastError: cleanupError(error),
        },
      });
      this.logger.warn({
        event: "ticket.attachments.cleanup.failed",
        outboxEventId: event.id,
        error: cleanupError(error),
      });
      return false;
    }
  }

  async processPending(limit = 25) {
    await this.prisma.outboxEvent.updateMany({
      where: {
        type: TICKET_ATTACHMENT_CLEANUP_REQUESTED,
        status: OutboxEventStatus.PROCESSING,
        processingAt: { lt: new Date(Date.now() - PROCESSING_LEASE_MS) },
      },
      data: {
        status: OutboxEventStatus.FAILED,
        processingAt: null,
        lastError: "Processamento interrompido; limpeza reagendada.",
      },
    });
    const events = await this.prisma.outboxEvent.findMany({
      where: {
        type: TICKET_ATTACHMENT_CLEANUP_REQUESTED,
        OR: [
          { status: OutboxEventStatus.PENDING },
          { status: OutboxEventStatus.FAILED, attempts: { lt: MAX_ATTEMPTS } },
        ],
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: limit,
      select: { id: true },
    });
    let processed = 0;
    for (const event of events) if (await this.process(event.id)) processed += 1;
    return { scanned: events.length, processed };
  }
}

function cleanupObjectKeys(tenantId: string, value: Prisma.JsonValue) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error("Invalid ticket cleanup payload");
  const { ticketId, objectKeys } = value as { ticketId?: unknown; objectKeys?: unknown };
  if (
    typeof tenantId !== "string" ||
    !tenantId ||
    typeof ticketId !== "string" ||
    !ticketId ||
    !Array.isArray(objectKeys) ||
    objectKeys.some((key) => !isTicketObjectKey(key, tenantId, ticketId))
  )
    throw Error("Invalid ticket cleanup scope");
  return objectKeys as string[];
}

export function cleanupError(error: unknown) {
  return error instanceof Error
    ? error.message.slice(0, 500)
    : "Falha ao excluir anexo do storage.";
}
