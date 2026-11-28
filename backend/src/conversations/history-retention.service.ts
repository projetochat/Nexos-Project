import { PlanEntitlementService } from "../platform/plan-entitlement.service";
import { BadRequestException, ConflictException, Inject, Injectable, Logger } from "@nestjs/common";
import { Prisma } from "../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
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
      Array<{ enabled: boolean; days: number; revision: number }>
    >(
      Prisma.sql`SELECT enabled,days,revision FROM trixus_chat_workspace.history_retention WHERE tenant_id=${tenantId}`,
    );
    return rows[0] ?? { enabled: false, days: 30, revision: 0 };
  }
  async save(tenantId: string, input: { enabled: boolean; days: number; revision: number }) {
    await this.entitlements.assertFeature(tenantId, "chat");
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw(
        Prisma.sql`SELECT true AS locked FROM pg_advisory_xact_lock(hashtextextended(${"history-retention:" + tenantId},0))`,
      );
      const existing = await tx.$queryRaw<Array<{ revision: number }>>(
        Prisma.sql`SELECT revision FROM trixus_chat_workspace.history_retention WHERE tenant_id=${tenantId} FOR UPDATE`,
      );
      if ((existing[0]?.revision ?? 0) !== input.revision)
        throw new ConflictException("A configuração foi alterada. Atualize e tente novamente.");
      const rows = await tx.$queryRaw<Array<{ enabled: boolean; days: number; revision: number }>>(
        Prisma.sql`INSERT INTO trixus_chat_workspace.history_retention(tenant_id,enabled,days,revision) VALUES(${tenantId},${input.enabled},${input.days},${input.revision + 1}) ON CONFLICT(tenant_id) DO UPDATE SET enabled=EXCLUDED.enabled,days=EXCLUDED.days,revision=EXCLUDED.revision,updated_at=CURRENT_TIMESTAMP RETURNING enabled,days,revision`,
      );
      return rows[0];
    });
  }

  async cleanConfigured() {
    const tenants = await this.db.$queryRaw<Array<{ tenant_id: string; days: number }>>(
      Prisma.sql`SELECT tenant_id,days FROM trixus_chat_workspace.history_retention WHERE enabled=true`,
    );
    for (const row of tenants) {
      try {
        await this.entitlements.assertFeature(row.tenant_id, "chat");
      } catch {
        continue;
      }
      const cutoff = this.cutoff(row.days);
      let cursor: string | undefined;
      for (let batch = 0; batch < 100; batch++) {
        const config = await this.configuration(row.tenant_id);
        if (!config.enabled || config.days !== row.days) break;
        const result = await this.cleanBatch(row.tenant_id, cutoff, 100, cursor, row.days);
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
  async preview(tenantId: string, days: number) {
    await this.entitlements.assertFeature(tenantId, "chat");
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
  ) {
    await this.entitlements.assertFeature(tenantId, "chat");
    const rows = await this.db.conversation.findMany({
      where: {
        tenantId,
        status: "FECHADA",
        closedAt: { lt: cutoff },
        ...(cursor ? { id: { gt: cursor } } : {}),
      },
      orderBy: { id: "asc" },
      take: limit,
      select: { id: true },
    });
    let deleted = 0,
      preserved = 0;
    for (const row of rows) {
      try {
        const impact = await this.purge.conversationImpact(row.id, tenantId);
        const result = await this.purge.purgeConversation(
          row.id,
          impact.snapshotToken,
          tenantId,
          cutoff,
          retentionDays,
          actorMembershipId,
        );
        if (result.status === "deleted") deleted++;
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
    }
    return { deleted, preserved, hasMore: rows.length === limit, cursor: rows.at(-1)?.id };
  }
}
