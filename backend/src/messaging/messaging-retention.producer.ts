import { Inject, Injectable, Optional, ServiceUnavailableException } from "@nestjs/common";
import { createHash } from "node:crypto";
import { OutboxEventStatus, Prisma } from "../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
import type { EvolutionWebhookTranslation } from "./evolution/evolution-webhook.translator";
import { maxSizeBytes } from "./media/messaging-media-storage.service";
import { downloadRemoteMedia } from "./media/remote-media-downloader";
import { EvolutionClient } from "./evolution/evolution.client";
import {
  DEFERRED_MESSAGING_EVENT,
  restoreDeferredEvent,
  serializeDeferredEvent,
  assertDeferredScope,
} from "./messaging-retention.contract";
@Injectable()
export class MessagingRetentionProducer {
  constructor(
    @Inject(PrismaService) protected readonly prisma: PrismaService,
    @Optional() @Inject(EvolutionClient) protected readonly evolution?: EvolutionClient,
  ) {}
  async deferIfPaused(
    connection: { id: string; tenantId: string },
    translated: EvolutionWebhookTranslation,
    force = false,
  ) {
    if (translated.kind === "connection" || translated.kind === "ignored") return false;
    const retained = await this.prisma.$transaction(async (tx) => {
      // Share the source-admission barrier with migration deletion. No event may
      // be acknowledged between the final dependency check and provider removal.
      await tx.$queryRaw(
        Prisma.sql`SELECT id FROM public.messaging_connections WHERE "tenantId"=${connection.tenantId} AND id=${connection.id} FOR SHARE`,
      );
      const current = await tx.messagingConnection.findFirst({
        where: { id: connection.id, tenantId: connection.tenantId },
        select: { serviceEnabled: true },
      });
      if (!current) return false;
      const pending = current.serviceEnabled
        ? await tx.outboxEvent.findFirst({
            where: this.pendingWhere(connection),
            select: { id: true },
          })
        : true;
      if (!force && current.serviceEnabled && !pending) return false;
      const serialized = JSON.stringify(translated);
      const aggregateId = `${connection.id}:${createHash("sha256").update(serialized).digest("hex")}`;
      const row = await tx.outboxEvent.upsert({
        where: {
          tenantId_type_aggregateId: {
            tenantId: connection.tenantId,
            type: DEFERRED_MESSAGING_EVENT,
            aggregateId,
          },
        },
        create: {
          tenantId: connection.tenantId,
          type: DEFERRED_MESSAGING_EVENT,
          aggregateId,
          payload: serializeDeferredEvent(translated),
        },
        update: {},
        select: { id: true, payload: true, status: true },
      });
      return row;
    });
    if (!retained) return false;
    // Acknowledge only after durable retention. Download outside the transaction.
    if (retained.status === OutboxEventStatus.PENDING)
      await this.captureRetainedMedia(connection, retained);
    return true;
  }
  async preserveMigrationMedia(tenantId: string, sourceId: string) {
    const rows = await this.prisma.outboxEvent.findMany({
      where: {
        tenantId,
        type: DEFERRED_MESSAGING_EVENT,
        status: {
          in: [OutboxEventStatus.PENDING, OutboxEventStatus.FAILED, OutboxEventStatus.PROCESSING],
        },
        OR: [
          { payload: { path: ["migrationMediaSourceId"], equals: sourceId } },
          { payload: { path: ["event", "connectionId"], equals: sourceId } },
        ],
      },
      orderBy: { id: "asc" },
      select: { id: true, payload: true, status: true },
    });
    for (const row of rows) {
      const translated = restoreDeferredEvent(row.payload);
      if (
        translated.kind !== "inbound" ||
        !translated.event.media ||
        translated.event.media.inlineBody
      )
        continue;
      if (row.status === OutboxEventStatus.PROCESSING)
        throw new ServiceUnavailableException(
          "A mídia está sendo processada. A migração aguardará sua conclusão.",
        );
      await this.captureRetainedMedia({ tenantId, id: translated.event.connectionId }, row);
      const latest = await this.prisma.outboxEvent.findFirst({
        where: { id: row.id, tenantId },
        select: { payload: true, status: true },
      });
      if (!latest || latest.status === OutboxEventStatus.PROCESSED) continue;
      const captured = restoreDeferredEvent(latest.payload);
      if (captured.kind === "inbound" && captured.event.media && !captured.event.media.inlineBody)
        throw new Error("A mídia pendente ainda depende da origem. Ela foi preservada.");
    }
  }
  protected async captureRetainedMedia(
    connection: { id: string; tenantId: string },
    row: { id: string; payload: Prisma.JsonValue },
  ) {
    try {
      const translated = restoreDeferredEvent(row.payload);
      assertDeferredScope(translated, connection);
      if (
        translated.kind !== "inbound" ||
        !translated.event.media ||
        translated.event.media.inlineBody
      )
        return;
      const media = translated.event.media;
      const limit = maxSizeBytes(translated.event.type);
      let body: Buffer;
      if (media.rawMessage && this.evolution) {
        // Migration rebinds the deferred event to the destination, but media still
        // belongs to the original provider instance. Never download it using the new number.
        const migratedSource = (row.payload as Record<string, Prisma.JsonValue> | null)
          ?.migrationMediaSourceId;
        const mediaConnectionId =
          typeof migratedSource === "string" ? migratedSource : connection.id;
        const current = await this.prisma.messagingConnection.findFirst({
          where: { id: mediaConnectionId, tenantId: connection.tenantId, archivedAt: null },
          select: { externalReference: true },
        });
        if (!current?.externalReference) throw new Error("Media connection unavailable");
        const downloaded = await this.evolution.getBase64FromMediaMessage({
          instanceName: current.externalReference,
          message: media.rawMessage,
          maxBytes: limit,
        });
        body = downloaded.body;
        media.mimetype ??= downloaded.mimeType;
        media.fileName ??= downloaded.fileName;
      } else if (media.url?.startsWith("http")) {
        body = await downloadRemoteMedia(media.url, { maxBytes: limit });
      } else throw new Error("Media capture source unavailable");
      if (!body.length || body.length > limit) throw new Error("Invalid media capture size");
      media.inlineBody = body;
      await this.prisma.outboxEvent.updateMany({
        where: {
          id: row.id,
          tenantId: connection.tenantId,
          type: DEFERRED_MESSAGING_EVENT,
          status: { in: [OutboxEventStatus.PENDING, OutboxEventStatus.FAILED] },
          // A migration may have rebound this row while media was downloading.
          // Never replace a newer routing reference with the stale captured payload.
          payload: { equals: row.payload as Prisma.InputJsonValue },
        },
        data: { payload: serializeDeferredEvent(translated), lastError: null },
      });
    } catch {
      await this.prisma.outboxEvent.updateMany({
        where: {
          id: row.id,
          tenantId: connection.tenantId,
          type: DEFERRED_MESSAGING_EVENT,
          status: OutboxEventStatus.PENDING,
          // A migration may have rebound this row while media was downloading.
          // Never replace a newer routing reference with the stale captured payload.
          payload: { equals: row.payload as Prisma.InputJsonValue },
        },
        data: { lastError: "MEDIA_CAPTURE_PENDING", attempts: { increment: 1 } },
      });
    }
  }
  protected pendingWhere(connection: {
    id: string;
    tenantId: string;
  }): Prisma.OutboxEventWhereInput {
    return {
      tenantId: connection.tenantId,
      type: DEFERRED_MESSAGING_EVENT,
      aggregateId: { startsWith: `${connection.id}:` },
      status: OutboxEventStatus.PENDING,
    };
  }
}
