import { findExternalMessage } from "./external-message-identity";
import { createHash } from "node:crypto";
import { ConflictException, Inject, Injectable, Logger, Optional } from "@nestjs/common";
import { MessageStatus } from "../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimePublisher } from "../realtime/realtime.publisher";
import { MessageStatusEvent } from "./messaging.contracts";

export const PENDING_MESSAGE_STATUS = "messaging.status.pending.v1";
const STATUS_RANK: Record<MessageStatus, number> = {
  PENDING: 0,
  CREATED: 0,
  QUEUED: 1,
  SENDING: 2,
  SENT: 3,
  FAILED: 3,
  DELIVERED: 4,
  READ: 5,
};

@Injectable()
export class MessagingStatusService {
  private readonly logger = new Logger(MessagingStatusService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Optional() @Inject(RealtimePublisher) private readonly realtime?: RealtimePublisher,
  ) {}

  async process(event: MessageStatusEvent) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const message = await findExternalMessage(this.prisma, event, {
        where: {
          tenantId: event.tenantId,
          connectionId: event.connectionId,
          providerMessageId: event.providerMessageId,
        },
      });
      if (!message) {
        const fingerprint = createHash("sha256")
          .update(
            JSON.stringify([
              event.tenantId,
              event.connectionId,
              event.providerOriginConnectionId ?? event.connectionId,
              event.providerMessageId,
              event.status,
              event.occurredAt,
              event.errorCode ?? null,
              event.errorMessage ?? null,
            ]),
          )
          .digest("hex");
        await this.prisma.outboxEvent.upsert({
          where: {
            tenantId_type_aggregateId: {
              tenantId: event.tenantId,
              type: PENDING_MESSAGE_STATUS,
              aggregateId: fingerprint,
            },
          },
          create: {
            tenantId: event.tenantId,
            type: PENDING_MESSAGE_STATUS,
            aggregateId: fingerprint,
            payload: JSON.parse(JSON.stringify({ version: 1, event })),
          },
          update: {},
        });
        return { updated: false, reason: "not_found" as const, retained: true };
      }

      if (!canProgress(message.status, event.status)) {
        return { updated: false, reason: "regression" as const, message };
      }

      const changed = await this.prisma.message.updateMany({
        where: {
          id: message.id,
          tenantId: event.tenantId,
          connectionId: event.connectionId,
          status: message.status,
          updatedAt: message.updatedAt,
        },
        data: {
          status: event.status,
          providerStatus: event.status.toLowerCase(),
          providerErrorCode: event.errorCode ?? null,
          providerErrorMessage: event.errorMessage ?? null,
          sentAt:
            event.status === MessageStatus.SENT ||
            event.status === MessageStatus.DELIVERED ||
            event.status === MessageStatus.READ
              ? (message.sentAt ?? event.occurredAt)
              : message.sentAt,
          deliveredAt:
            event.status === MessageStatus.DELIVERED || event.status === MessageStatus.READ
              ? (message.deliveredAt ?? event.occurredAt)
              : message.deliveredAt,
          readAt: event.status === MessageStatus.READ ? event.occurredAt : message.readAt,
          failedAt: event.status === MessageStatus.FAILED ? event.occurredAt : message.failedAt,
        },
      });

      if (changed.count !== 1) continue;
      const updated = await this.prisma.message.findUniqueOrThrow({ where: { id: message.id } });
      this.logger.log({
        event: "messaging.status.processed",
        messageId: updated.id,
        connectionId: event.connectionId,
        eventType: event.status,
      });
      this.realtime?.publishMessageStatusUpdated({
        tenantId: event.tenantId,
        conversationId: updated.conversationId,
        messageId: updated.id,
        previousStatus: message.status,
        status: updated.status,
        updatedAt: updated.updatedAt,
        failureCode: updated.providerErrorCode,
      });
      return { updated: true, message: updated };
    }
    throw new ConflictException({ code: "MESSAGE_STATUS_CONCURRENT_RETRY" });
  }
  async processPending(limit = 25) {
    await this.prisma.outboxEvent.updateMany({
      where: {
        type: PENDING_MESSAGE_STATUS,
        status: "PROCESSING",
        processingAt: { lt: new Date(Date.now() - 300000) },
        attempts: { gte: 25 },
      },
      data: {
        status: "FAILED",
        processingAt: null,
        lastError: "PENDING_STATUS_MANUAL_RECONCILIATION_EXHAUSTED",
      },
    });
    await this.prisma.outboxEvent.updateMany({
      where: {
        type: PENDING_MESSAGE_STATUS,
        status: "PROCESSING",
        processingAt: { lt: new Date(Date.now() - 300000) },
        attempts: { lt: 25 },
      },
      data: { status: "PENDING", processingAt: null, lastError: "INTERRUPTED_PENDING_STATUS" },
    });
    const jobs = await this.prisma.outboxEvent.findMany({
      where: {
        type: PENDING_MESSAGE_STATUS,
        status: { in: ["PENDING", "FAILED"] },
        attempts: { lt: 25 },
        updatedAt: { lt: new Date(Date.now() - 1000) },
      },
      orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
      take: limit,
    });
    let processed = 0;
    for (const job of jobs) {
      const lease = new Date();
      const own = {
        id: job.id,
        type: PENDING_MESSAGE_STATUS,
        status: "PROCESSING" as const,
        processingAt: lease,
      };
      if (
        (
          await this.prisma.outboxEvent.updateMany({
            where: {
              id: job.id,
              status: job.status,
              updatedAt: job.updatedAt,
              attempts: { lt: 25 },
            },
            data: { status: "PROCESSING", processingAt: lease, attempts: { increment: 1 } },
          })
        ).count !== 1
      )
        continue;
      try {
        const p = job.payload as unknown as { version: number; event: MessageStatusEvent };
        if (
          p?.version !== 1 ||
          p.event?.tenantId !== job.tenantId ||
          !Object.hasOwn(STATUS_RANK, p.event.status) ||
          !p.event.connectionId ||
          !p.event.providerMessageId
        )
          throw Error("Invalid retained status");
        const event = { ...p.event, occurredAt: new Date(p.event.occurredAt) };
        if (!Number.isFinite(event.occurredAt.getTime())) throw Error("Invalid status date");
        const connection = await this.prisma.messagingConnection.findFirst({
          where: {
            id: event.connectionId,
            tenantId: job.tenantId,
            archivedAt: null,
            serviceEnabled: true,
          },
          select: { id: true },
        });
        const target =
          connection &&
          (await findExternalMessage(this.prisma, event, {
            where: {
              tenantId: job.tenantId,
              connectionId: event.connectionId,
              providerMessageId: event.providerMessageId,
            },
            select: { id: true },
          }));
        if (!target) {
          await this.prisma.outboxEvent.updateMany({
            where: own,
            data: {
              status: "PENDING",
              processingAt: null,
              attempts: { decrement: 1 },
              lastError: "WAITING_STATUS_TARGET_OR_CONNECTION",
            },
          });
          continue;
        }
        const result = await this.process(event);
        const done = await this.prisma.outboxEvent.updateMany({
          where: own,
          data:
            result.updated || result.reason === "regression"
              ? {
                  status: "PROCESSED",
                  processedAt: new Date(),
                  processingAt: null,
                  lastError: null,
                }
              : {
                  status: "PENDING",
                  processingAt: null,
                  attempts: { decrement: 1 },
                  lastError: "WAITING_STATUS_TARGET",
                },
        });
        if (done.count === 1 && (result.updated || result.reason === "regression")) processed++;
      } catch {
        await this.prisma.outboxEvent.updateMany({
          where: own,
          data: {
            status: "FAILED",
            processingAt: null,
            lastError: "PENDING_STATUS_RECONCILIATION_REQUIRED",
          },
        });
      }
    }
    return { scanned: jobs.length, processed };
  }
}

export function canProgress(current: MessageStatus, next: MessageStatus) {
  if (current === next) return true;
  if (current === MessageStatus.FAILED && next !== MessageStatus.FAILED) return false;
  if (next === MessageStatus.FAILED) return true;
  return STATUS_RANK[next] >= STATUS_RANK[current];
}
