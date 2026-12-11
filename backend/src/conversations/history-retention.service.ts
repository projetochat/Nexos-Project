import { PlanEntitlementService } from "../platform/plan-entitlement.service";
import { BadRequestException, ConflictException, Inject, Injectable, Logger } from "@nestjs/common";
import { Prisma } from "../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
import { MESSAGING_MEDIA_CLEANUP_REQUESTED } from "../messaging/media-cleanup.contract";
import { ConversationPurgeService } from "./conversation-purge.service";

@Injectable()
export class HistoryRetentionService {
  private readonly logger = new Logger(HistoryRetentionService.name);
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(ConversationPurgeService) private readonly purge: ConversationPurgeService,
    @Inject(PlanEntitlementService) private readonly entitlements: PlanEntitlementService,
  ) {}
  async configuration(tenantId: string) {
    await this.entitlements.assertFeature(tenantId, "chat");
    const rows = await this.db.$queryRaw<
      Array<{ enabled: boolean; days: number; revision: number; media: boolean; texts: boolean }>
    >(
      Prisma.sql`SELECT enabled,days,revision,media,texts FROM trixus_chat_workspace.history_retention WHERE tenant_id=${tenantId}`,
    );
    return rows[0] ?? { enabled: false, days: 30, revision: 0, media: true, texts: false };
  }
  async save(
    tenantId: string,
    input: { enabled: boolean; days: number; revision: number; media?: boolean; texts?: boolean },
  ) {
    await this.entitlements.assertFeature(tenantId, "chat");
    this.selection(input);
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw(
        Prisma.sql`SELECT true AS locked FROM pg_advisory_xact_lock(hashtextextended(${"history-retention:" + tenantId},0))`,
      );
      const existing = await tx.$queryRaw<Array<{ revision: number }>>(
        Prisma.sql`SELECT revision FROM trixus_chat_workspace.history_retention WHERE tenant_id=${tenantId} FOR UPDATE`,
      );
      if ((existing[0]?.revision ?? 0) !== input.revision)
        throw new ConflictException("A configuração foi alterada. Atualize e tente novamente.");
      const rows = await tx.$queryRaw<
        Array<{ enabled: boolean; days: number; revision: number; media: boolean; texts: boolean }>
      >(
        Prisma.sql`INSERT INTO trixus_chat_workspace.history_retention(tenant_id,enabled,days,revision,media,texts) VALUES(${tenantId},${input.enabled},${input.days},${input.revision + 1},${input.media ?? true},${input.texts ?? false}) ON CONFLICT(tenant_id) DO UPDATE SET enabled=EXCLUDED.enabled,days=EXCLUDED.days,revision=EXCLUDED.revision,media=EXCLUDED.media,texts=EXCLUDED.texts,updated_at=CURRENT_TIMESTAMP RETURNING enabled,days,revision,media,texts`,
      );
      return rows[0];
    });
  }

  private admitted(admission: () => boolean) {
    try {
      return admission() === true;
    } catch {
      return false;
    }
  }

  async cleanConfigured(admission: () => boolean = () => true) {
    if (!this.admitted(admission)) return;
    const tenants = await this.db.$queryRaw<
      Array<{ tenant_id: string; days: number; media: boolean; texts: boolean }>
    >(
      Prisma.sql`SELECT tenant_id,days,media,texts FROM trixus_chat_workspace.history_retention WHERE enabled=true`,
    );
    for (const row of tenants) {
      if (!this.admitted(admission)) return;
      try {
        await this.entitlements.assertFeature(row.tenant_id, "chat");
      } catch {
        continue;
      }
      const cutoff = this.cutoff(row.days);
      let cursor: string | undefined;
      for (let batch = 0; batch < 100; batch++) {
        if (!this.admitted(admission)) return;
        const config = await this.configuration(row.tenant_id);
        if (!this.admitted(admission)) return;
        if (
          !config.enabled ||
          config.days !== row.days ||
          config.media !== row.media ||
          config.texts !== row.texts
        )
          break;
        const result = await this.cleanBatch(
          row.tenant_id,
          cutoff,
          100,
          cursor,
          row.days,
          undefined,
          row,
          admission,
        );
        if (!result.hasMore || !result.cursor) break;
        cursor = result.cursor;
      }
    }
  }
  cutoff(days: number) {
    if (!Number.isInteger(days) || days < 1 || days > 36500)
      throw new BadRequestException("Informe um período válido em dias.");
    return new Date(Date.now() - days * 86400000);
  }
  async preview(
    tenantId: string,
    days: number,
    selection: { media?: boolean; texts?: boolean } = {},
  ) {
    await this.entitlements.assertFeature(tenantId, "chat");
    this.selection(selection);
    const cutoff = this.cutoff(days);
    const count = await this.db.conversation.count({
      where: { tenantId, status: "FECHADA", closedAt: { lt: cutoff } },
    });
    return { count, cutoff: cutoff.toISOString() };
  }
  async cleanBatch(
    tenantId: string,
    cutoff: Date,
    limit = 100,
    cursor?: string,
    retentionDays?: number,
    actorMembershipId?: string,
    selection: { media?: boolean; texts?: boolean } = {},
    admission: () => boolean = () => true,
  ) {
    const selected = this.selection(selection);
    if (!this.admitted(admission)) return { deleted: 0, preserved: 0, hasMore: false, cursor };
    await this.entitlements.assertFeature(tenantId, "chat");
    if (!this.admitted(admission)) return { deleted: 0, preserved: 0, hasMore: false, cursor };
    const rows = await this.db.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      SELECT c.id FROM public.conversations c WHERE c."tenantId"=${tenantId}
      AND c.status='FECHADA' AND c."closedAt"<${cutoff}
      ${cursor ? Prisma.sql`AND c.id>${cursor}` : Prisma.empty}
      AND EXISTS(SELECT 1 FROM public.messages m LEFT JOIN trixus_chat_workspace.message_content_retention r
        ON r.tenant_id=m."tenantId" AND r.message_id=m.id
        WHERE m."tenantId"=${tenantId} AND m."conversationId"=c.id AND m.direction<>'SYSTEM' AND m.type<>'SYSTEM'
        AND ((${selected.media} AND r.media_at IS NULL) OR (${selected.texts} AND r.text_at IS NULL)))
      AND NOT EXISTS(SELECT 1 FROM public.outbox_events o WHERE o."tenantId"=${tenantId}
        AND (o."aggregateId"=c.id OR o."aggregateId" IN(SELECT id FROM public.messages WHERE "tenantId"=${tenantId} AND "conversationId"=c.id))
        AND o.status IN('PENDING','PROCESSING') AND o.type<>${MESSAGING_MEDIA_CLEANUP_REQUESTED})
      ORDER BY c.id LIMIT ${limit}`);
    let deleted = 0,
      preserved = 0;
    let processedCursor = cursor;
    for (const row of rows) {
      if (!this.admitted(admission))
        return { deleted, preserved, hasMore: false, cursor: processedCursor };
      try {
        const changed = await this.cleanContent(row.id, tenantId, cutoff, selected, retentionDays);
        if (changed) deleted++;
        else preserved++;
      } catch (error) {
        preserved++;
        this.logger.warn({
          event: "history.retention.preserved",
          tenantId,
          conversationId: row.id,
          error: error instanceof Error ? error.name : "Error",
        });
      }
      processedCursor = row.id;
    }
    return { deleted, preserved, hasMore: rows.length === limit, cursor: rows.at(-1)?.id };
  }
  private selection(value: { media?: boolean; texts?: boolean }) {
    const selected = { media: value.media ?? true, texts: value.texts ?? false };
    if (!selected.media && !selected.texts)
      throw new BadRequestException("Selecione mídias ou textos para a limpeza.");
    return selected;
  }

  private async cleanContent(
    id: string,
    tenantId: string,
    cutoff: Date,
    selected: { media: boolean; texts: boolean },
    retentionDays?: number,
  ) {
    return this.db.$transaction(async (tx) => {
      if (retentionDays !== undefined) {
        const policy = await tx.$queryRaw<Array<{ tenant_id: string }>>(Prisma.sql`
          SELECT tenant_id FROM trixus_chat_workspace.history_retention
          WHERE tenant_id=${tenantId} AND enabled=true AND days=${retentionDays}
          AND media=${selected.media} AND texts=${selected.texts} FOR SHARE`);
        if (!policy.length) return false;
      }
      const eligible = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT id FROM public.conversations WHERE "tenantId"=${tenantId} AND id=${id}
        AND status='FECHADA' AND "closedAt" < ${cutoff} FOR UPDATE`);
      if (!eligible.length) return false;
      const pending = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT id FROM public.outbox_events WHERE "tenantId"=${tenantId}
        AND ("aggregateId"=${id} OR "aggregateId" IN
          (SELECT id FROM public.messages WHERE "tenantId"=${tenantId} AND "conversationId"=${id}))
        AND status IN ('PENDING','PROCESSING') AND type<>${MESSAGING_MEDIA_CLEANUP_REQUESTED}
        ORDER BY id FOR UPDATE`);
      if (pending.length) return false;
      const messages = await tx.$queryRaw<
        Array<{ id: string; mediaStorageKey: string | null; changed: boolean }>
      >(Prisma.sql`
        SELECT m.id,m."mediaStorageKey", (( ${selected.media} AND r.media_at IS NULL AND
          (m."mediaStorageKey" IS NOT NULL OR m."mediaProviderUrl" IS NOT NULL)) OR
          (${selected.texts} AND r.text_at IS NULL AND
          (m.content IS NOT NULL OR m."mediaCaption" IS NOT NULL OR m."interactiveData" IS NOT NULL OR m."quotedContentPreview" IS NOT NULL))) AS changed
        FROM public.messages m LEFT JOIN trixus_chat_workspace.message_content_retention r ON r.tenant_id=m."tenantId" AND r.message_id=m.id
        WHERE m."tenantId"=${tenantId} AND m."conversationId"=${id} AND direction<>'SYSTEM' AND type<>'SYSTEM' ORDER BY m.id FOR UPDATE OF m`);
      for (const message of messages) {
        await tx.$executeRaw(Prisma.sql`INSERT INTO trixus_chat_workspace.message_content_retention
          (tenant_id,message_id,media_at,text_at,storage_key)
          VALUES(${tenantId},${message.id},CASE WHEN ${selected.media} THEN CURRENT_TIMESTAMP END,
          CASE WHEN ${selected.texts} THEN CURRENT_TIMESTAMP END,CASE WHEN ${selected.media} THEN ${message.mediaStorageKey} END)
          ON CONFLICT(tenant_id,message_id) DO UPDATE SET
          media_at=COALESCE(message_content_retention.media_at,EXCLUDED.media_at),
          text_at=COALESCE(message_content_retention.text_at,EXCLUDED.text_at),
          storage_key=COALESCE(message_content_retention.storage_key,EXCLUDED.storage_key)`);
      }
      // Database triggers enforce the tombstone even if a late provider/download update arrives.
      await tx.$executeRaw(Prisma.sql`UPDATE public.messages SET "updatedAt"=CURRENT_TIMESTAMP
        WHERE "tenantId"=${tenantId} AND "conversationId"=${id} AND direction<>'SYSTEM' AND type<>'SYSTEM'`);
      if (selected.texts)
        await tx.conversation.updateMany({
          where: { id, tenantId, status: "FECHADA", closedAt: { lt: cutoff } },
          data: { lastMessagePreview: null },
        });
      if (selected.texts)
        await tx.$executeRaw(Prisma.sql`UPDATE public.messages SET "quotedContentPreview"=NULL
        WHERE "tenantId"=${tenantId} AND "quotedMessageId" IN
        (SELECT message_id FROM trixus_chat_workspace.message_content_retention WHERE tenant_id=${tenantId} AND text_at IS NOT NULL)`);
      if (selected.texts)
        await tx.$executeRaw(Prisma.sql`UPDATE trixus_chat_workspace.audio_transcriptions SET content=NULL,
        status='failed',error='Conteúdo removido pela limpeza do histórico.',updated_at=CURRENT_TIMESTAMP
        WHERE tenant_id=${tenantId} AND message_id IN
        (SELECT id FROM public.messages WHERE "tenantId"=${tenantId} AND "conversationId"=${id} AND direction<>'SYSTEM')`);
      const keys = selected.media
        ? [...new Set(messages.flatMap((m) => (m.mediaStorageKey ? [m.mediaStorageKey] : [])))]
        : [];
      if (keys.length)
        await tx.outboxEvent.create({
          data: {
            tenantId,
            aggregateId: id,
            type: MESSAGING_MEDIA_CLEANUP_REQUESTED,
            payload: { objectKeys: keys, preserveSharedReferences: true },
          },
        });
      return messages.some((message) => message.changed);
    });
  }
}
