import { MessagingRetentionProducer } from "./messaging-retention.producer";
import {
  DEFERRED_MESSAGING_EVENT,
  restoreDeferredEvent,
  serializeDeferredEvent,
  assertDeferredScope,
} from "./messaging-retention.contract";
export {
  DEFERRED_MESSAGING_EVENT,
  restoreDeferredEvent,
  serializeDeferredEvent,
} from "./messaging-retention.contract";
import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from "@nestjs/common";
import { MessageMediaState, OutboxEventStatus, Prisma } from "../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
import { MessagingInboundService } from "./messaging-inbound.service";
import { MessagingReactionService } from "./messaging-reaction.service";
import { MessagingStatusService } from "./messaging-status.service";

import { lockMessagingServiceState } from "./service-availability";
import { EvolutionClient } from "./evolution/evolution.client";

@Injectable()
export class MessagingServicePauseService
  extends MessagingRetentionProducer
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(MessagingServicePauseService.name);
  private timer?: ReturnType<typeof setInterval>;
  private running?: Promise<void>;
  private stopping = false;
  private readonly captureCursors = new Map<string, string>();

  constructor(
    @Inject(PrismaService) prisma: PrismaService,
    @Inject(MessagingInboundService) private readonly inbound: MessagingInboundService,
    @Inject(MessagingReactionService) private readonly reactions: MessagingReactionService,
    @Inject(MessagingStatusService) private readonly status: MessagingStatusService,
    @Optional() @Inject(EvolutionClient) evolution?: EvolutionClient,
    @Optional() private readonly ownershipAdmission: () => boolean = () => true,
  ) {
    super(prisma, evolution);
  }

  private admitted() {
    try {
      return this.ownershipAdmission() === true;
    } catch {
      return false;
    }
  }

  onModuleInit() {
    if (this.stopping || this.timer || !this.admitted()) return;
    if (!this.replayWorkerEnabled()) {
      this.logger.warn({
        event: "messaging.service.replay_disabled",
        reason: "TRIXUS_DEFERRED_REPLAY_WORKER_ENABLED=false",
      });
      return;
    }
    this.timer = setInterval(() => this.scheduleDrain(), 5000);
    this.timer.unref();
    this.scheduleDrain();
  }

  async onModuleDestroy() {
    this.stopping = true;
    clearInterval(this.timer);
    await this.running;
  }

  private scheduleDrain() {
    if (!this.replayWorkerEnabled() || this.running || this.stopping || !this.admitted()) return;
    this.running = this.drain()
      .catch(() => {
        this.logger.warn("Falha ao importar mensagens retidas; nova tentativa no próximo ciclo.");
      })
      .finally(() => {
        this.running = undefined;
      });
  }

  async drain() {
    if (!this.replayWorkerEnabled()) return;
    const connections = await this.prisma.messagingConnection.findMany({
      where: { archivedAt: null },
      select: { id: true, tenantId: true, serviceEnabled: true },
    });
    for (const connection of connections) {
      try {
        // Protect media while paused, before provider references expire.
        const cursor = this.captureCursors.get(connection.id);
        const retained = await this.prisma.outboxEvent.findMany({
          where: this.pendingWhere(connection),
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          take: 1,
          ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        });
        if (retained.length === 1)
          this.captureCursors.set(connection.id, retained[retained.length - 1].id);
        else this.captureCursors.delete(connection.id);
        for (const row of retained) await this.captureRetainedMedia(connection, row);
        if (connection.serviceEnabled === false) continue;
        // A database lock also serializes replay across multiple backend processes.
        await this.prisma.$transaction(
          async (tx) => {
            const locks = await tx.$queryRaw<Array<{ acquired: boolean }>>`
          SELECT pg_try_advisory_xact_lock(hashtextextended(${`service-replay:${connection.tenantId}:${connection.id}`}, 0)) AS acquired`;
            if (!locks[0]?.acquired) return;
            await lockMessagingServiceState(tx, connection.tenantId, connection.id);
            const events = await tx.outboxEvent.findMany({
              where: this.pendingWhere(connection),
              orderBy: [{ attempts: "asc" }, { createdAt: "asc" }, { id: "asc" }],
              take: 1,
            });
            for (const row of events) {
              const current = await tx.messagingConnection.findFirst({
                where: {
                  id: connection.id,
                  tenantId: connection.tenantId,
                  serviceEnabled: true,
                  archivedAt: null,
                },
                select: { id: true },
              });
              if (!current) break;
              const translated = restoreDeferredEvent(row.payload);
              assertDeferredScope(translated, connection);
              if (
                translated.kind === "inbound" &&
                translated.event.media &&
                !translated.event.media.inlineBody
              ) {
                await this.retainForRetry(tx, row.id, "MEDIA_CAPTURE_PENDING");
                continue;
              }
              if (translated.kind !== "inbound") {
                const predecessor = await tx.outboxEvent.findFirst({
                  where: {
                    ...this.pendingWhere(connection),
                    id: { not: row.id },
                    AND: [
                      {
                        payload: {
                          path: ["event", "providerMessageId"],
                          equals: translated.event.providerMessageId,
                        },
                      },
                      {
                        OR: [
                          {
                            payload: {
                              path: ["event", "providerOriginConnectionId"],
                              equals:
                                translated.event.providerOriginConnectionId ??
                                translated.event.connectionId,
                            },
                          },
                          ...(translated.event.providerOriginConnectionId &&
                          translated.event.providerOriginConnectionId !==
                            translated.event.connectionId
                            ? []
                            : [
                                {
                                  payload: {
                                    path: ["event", "providerOriginConnectionId"],
                                    equals: Prisma.DbNull,
                                  },
                                },
                              ]),
                        ],
                      },
                    ],
                    OR: [
                      { createdAt: { lt: row.createdAt } },
                      { createdAt: row.createdAt, id: { lt: row.id } },
                    ],
                  },
                  select: { id: true },
                });
                if (predecessor) {
                  await this.retainForRetry(tx, row.id, "TARGET_PREDECESSOR_PENDING");
                  continue;
                }
              }
              let result: unknown;
              if (translated.kind === "inbound") {
                try {
                  result = await this.inbound.process(translated.event, {
                    suppressAutomaticReply: true,
                    requireMediaReady: true,
                  });
                } catch {
                  await this.retainForRetry(tx, row.id, "INGESTION_PENDING");
                  continue;
                }
                const message = (
                  result as { message?: { mediaState?: string; mediaStorageKey?: string | null } }
                )?.message;
                if (
                  translated.event.media &&
                  (message?.mediaState !== MessageMediaState.READY || !message.mediaStorageKey)
                ) {
                  await this.retainForRetry(tx, row.id, "MEDIA_INGESTION_PENDING");
                  continue;
                }
              } else if (translated.kind === "edit")
                result = await this.inbound.processEdit(translated.event, {
                  preserveLatestPreview: true,
                });
              else if (translated.kind === "delete")
                result = await this.inbound.processDeletion(translated.event);
              else if (translated.kind === "reaction")
                result = await this.reactions.process(translated.event);
              else result = await this.status.process(translated.event);
              const reason = (result as { reason?: string } | undefined)?.reason?.toLowerCase();
              if (reason === "message_not_found" || reason === "not_found") {
                // The original message can arrive later. Keep this operation and
                // allow the next rows to introduce its target before the retry.
                await this.retainForRetry(tx, row.id, "TARGET_NOT_FOUND");
                continue;
              }
              await tx.outboxEvent.update({
                where: { id: row.id },
                data: {
                  status: OutboxEventStatus.PROCESSED,
                  processedAt: new Date(),
                  payload: {},
                  lastError: null,
                },
              });
            }
          },
          { timeout: 120000 },
        );
      } catch {
        this.logger.warn({
          event: "messaging.service.replay_failed",
          connectionId: connection.id,
          tenantId: connection.tenantId,
          message: "Mensagens retidas aguardam nova tentativa; outras instâncias continuam.",
        });
      }
    }
  }

  private async retainForRetry(tx: Prisma.TransactionClient, id: string, reason: string) {
    await tx.outboxEvent.update({
      where: { id },
      data: { lastError: reason, attempts: { increment: 1 } },
    });
  }

  protected replayWorkerEnabled() {
    return process.env.TRIXUS_DEFERRED_REPLAY_WORKER_ENABLED !== "false";
  }
}
