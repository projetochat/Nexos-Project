import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Prisma } from "../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
import type { AuthenticatedUser } from "../auth/auth.types";
import { PlanEntitlementService } from "../platform/plan-entitlement.service";
import { appendChatWaitingConfigurationAudit } from "../control/audit-append.participant";
import { licensedChatRoutingMembers } from "../platform/chat-routing-membership-access.participant";
import { conversationVisibilityWhere } from "./conversation-visibility";
import {
  conversationQueueForNotification,
  type ConversationQueueTab,
} from "./conversation-queue-scope";
import {
  defaultChatWaitingConfiguration,
  validateChatWaitingConfiguration,
  waitingStage,
  popupIntervalElapsed,
  type ChatWaitingConfiguration,
} from "./chat-waiting-policy";

type ConfigRow = { revision: number; configuration: unknown };
type Db = Pick<
  Prisma.TransactionClient,
  "$queryRaw" | "$executeRaw" | "conversation" | "departmentMembership"
>;
export type WaitingFilters = { connectionId?: string; customerId?: string; departmentId?: string };
type WaitingRow = {
  conversationId: string;
  cycleMessageId: string;
  protocol: string | null;
  contactName: string;
  assignedName: string | null;
  assignedMembershipId: string | null;
  departmentId: string | null;
  queue: ConversationQueueTab;
  waitingSince: Date;
  minutes: number;
  level: "agent" | "supervision";
};
function assertContext(current: AuthenticatedUser) {
  if (
    !current.tenantId ||
    current.portalAccessId ||
    current.impersonationSessionId ||
    (current.surface && current.surface !== "tenant")
  )
    throw new ForbiddenException("Esta sessão não pode acessar Clientes em Espera.");
}
function configuration(row: ConfigRow | undefined) {
  try {
    return row
      ? validateChatWaitingConfiguration(row.configuration)
      : defaultChatWaitingConfiguration();
  } catch {
    throw new ServiceUnavailableException(
      "A configuração de Clientes em Espera precisa ser revisada.",
    );
  }
}
@Injectable()
export class ChatWaitingService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(PlanEntitlementService) private readonly entitlements: PlanEntitlementService,
  ) {}
  private async context(current: AuthenticatedUser) {
    assertContext(current);
    await this.entitlements.assertFeature(current.tenantId, "chat");
  }
  private async read(db: Pick<Db, "$queryRaw">, tenantId: string, lock = false) {
    const rows = await db.$queryRaw<ConfigRow[]>(
      Prisma.sql`SELECT revision,configuration FROM trixus_chat_waiting.configuration WHERE tenant_id=${tenantId} ${lock ? Prisma.sql`FOR SHARE` : Prisma.empty}`,
    );
    return {
      revision: rows[0]?.revision ?? 0,
      configuration: configuration(rows[0]),
      defaults: defaultChatWaitingConfiguration(),
    };
  }
  async getConfiguration(current: AuthenticatedUser) {
    await this.context(current);
    return this.read(this.prisma, current.tenantId);
  }
  async saveConfiguration(
    current: AuthenticatedUser,
    input: { expectedRevision: number; configuration: unknown },
  ) {
    await this.context(current);
    if (
      !Number.isSafeInteger(input.expectedRevision) ||
      input.expectedRevision < 0 ||
      input.expectedRevision >= 2147483647 ||
      !Object.hasOwn(input, "configuration")
    )
      throw new BadRequestException("Versão de configuração inválida.");
    let next: ChatWaitingConfiguration;
    try {
      next =
        input.configuration === null
          ? defaultChatWaitingConfiguration()
          : validateChatWaitingConfiguration(input.configuration);
    } catch (error) {
      throw new BadRequestException((error as Error).message);
    }
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw(
        Prisma.sql`SELECT id FROM tenants WHERE id=${current.tenantId} FOR UPDATE`,
      );
      const actors = await tx.$queryRaw<Array<{ id: string }>>(
        Prisma.sql`SELECT m.id FROM tenant_memberships m JOIN users u ON u.id=m."userId" JOIN roles r ON r.id=m."roleId" AND r."tenantId"=m."tenantId" WHERE m."tenantId"=${current.tenantId} AND m.id=${current.membershipId} AND m."userId"=${current.userId} AND m.status='ACTIVE' AND u.status='ACTIVE' AND r.active=true AND (r.key='tenant_admin' OR EXISTS(SELECT 1 FROM role_permissions rp WHERE rp."roleId"=r.id AND rp."permissionId"='chat.configure')) FOR SHARE OF m,u,r`,
      );
      if (!actors.length)
        throw new ForbiddenException("Seu perfil não permite configurar Clientes em Espera.");
      const [previous] = await tx.$queryRaw<ConfigRow[]>(
        Prisma.sql`SELECT revision,configuration FROM trixus_chat_waiting.configuration WHERE tenant_id=${current.tenantId} FOR UPDATE`,
      );
      if ((previous?.revision ?? 0) !== input.expectedRevision)
        throw new ConflictException(
          "Esta configuração foi alterada. Reabra a aba para carregar a versão atual.",
        );
      const before = configuration(previous);
      if (JSON.stringify(before) === JSON.stringify(next))
        return {
          revision: previous?.revision ?? 0,
          configuration: next,
          defaults: defaultChatWaitingConfiguration(),
        };
      const revision = (previous?.revision ?? 0) + 1;
      await tx.$executeRaw(
        Prisma.sql`INSERT INTO trixus_chat_waiting.configuration(tenant_id,revision,configuration,updated_by_membership_id,updated_at)VALUES(${current.tenantId},${revision},${JSON.stringify(next)}::jsonb,${current.membershipId},CURRENT_TIMESTAMP) ON CONFLICT(tenant_id)DO UPDATE SET revision=EXCLUDED.revision,configuration=EXCLUDED.configuration,updated_by_membership_id=EXCLUDED.updated_by_membership_id,updated_at=EXCLUDED.updated_at`,
      );
      await appendChatWaitingConfigurationAudit(tx, current, {
        revision,
        before: before as unknown as Prisma.InputJsonValue,
        after: next as unknown as Prisma.InputJsonValue,
      });
      return { revision, configuration: next, defaults: defaultChatWaitingConfiguration() };
    });
  }
  private async pending(
    db: Db,
    current: AuthenticatedUser,
    config: ChatWaitingConfiguration,
    now: Date,
    filters: WaitingFilters = {},
    lock = false,
  ) {
    const result: WaitingRow[] = [];
    let after: string | undefined;
    for (;;) {
      const where: Prisma.ConversationWhereInput = {
        AND: [
          conversationVisibilityWhere(current),
          {
            tenantId: current.tenantId,
            archivedAt: null,
            status: { not: "FECHADA" },
            ...(after ? { id: { gt: after } } : {}),
            ...(filters.connectionId ? { connectionId: filters.connectionId } : {}),
            ...(filters.departmentId ? { departmentId: filters.departmentId } : {}),
            ...(filters.customerId ? { contact: { customerId: filters.customerId } } : {}),
          },
        ],
      };
      const selection = {
        id: true,
        protocol: true,
        status: true,
        assignedMembershipId: true,
        departmentId: true,
        lead: { select: { status: true } },
        contact: { select: { name: true } },
        assignedMembership: { select: { presentationName: true } },
      } as const;
      let page = await db.conversation.findMany({
        where,
        select: selection,
        orderBy: { id: "asc" },
        take: 250,
      });
      if (!page.length) return result;
      const lastId = page.at(-1)!.id;
      const full = page.length === 250;
      if (lock) {
        const ids = page.map((row) => row.id);
        await db.$queryRaw(
          Prisma.sql`SELECT id FROM conversations WHERE "tenantId"=${current.tenantId} AND id IN (${Prisma.join(ids)}) ORDER BY id FOR SHARE`,
        );
        page = await db.conversation.findMany({
          where: { AND: [where, { id: { in: ids } }] },
          select: selection,
          orderBy: { id: "asc" },
        });
      }
      const monitored = page.filter((row) => {
        const queue = conversationQueueForNotification({ ...row, leadStatus: row.lead?.status });
        return queue && config.queues[queue].enabled;
      });
      if (monitored.length) {
        const cycles = await db.$queryRaw<
          Array<{ conversationId: string; cycleMessageId: string; waitingSince: Date }>
        >(
          Prisma.sql`SELECT c.id AS "conversationId",pending.id AS "cycleMessageId",pending."createdAt" AS "waitingSince" FROM conversations c CROSS JOIN LATERAL(SELECT GREATEST((SELECT responded_at FROM trixus_chat_workspace.responses response WHERE response.tenant_id=c."tenantId" AND response.conversation_id=c.id),MAX(COALESCE(m."sentAt",m."providerAcceptedAt",m."createdAt"))) AS responded_at FROM messages m WHERE m."tenantId"=c."tenantId" AND m."conversationId"=c.id AND m.direction='OUTBOUND' AND m.type<>'SYSTEM' AND m.status IN('SENT','DELIVERED','READ'))reply JOIN LATERAL(SELECT m.id,m."createdAt" FROM messages m WHERE m."tenantId"=c."tenantId" AND m."conversationId"=c.id AND m.direction='INBOUND' AND m.type<>'SYSTEM' AND (reply.responded_at IS NULL OR m."createdAt">reply.responded_at) ORDER BY m."createdAt",m.id LIMIT 1)pending ON TRUE WHERE c."tenantId"=${current.tenantId} AND c.id IN (${Prisma.join(monitored.map((row) => row.id))}) AND c."archivedAt" IS NULL AND c.status<>'FECHADA'`,
        );
        for (const cycle of cycles) {
          const row = monitored.find((row) => row.id === cycle.conversationId)!;
          const queue = conversationQueueForNotification({ ...row, leadStatus: row.lead?.status })!;
          const level = waitingStage(config, queue, cycle.waitingSince, now);
          if (level !== "none")
            result.push({
              ...cycle,
              queue,
              level,
              protocol: row.protocol,
              contactName: row.contact.name,
              assignedName: row.assignedMembership?.presentationName ?? null,
              assignedMembershipId: row.assignedMembershipId,
              departmentId: row.departmentId,
              minutes: Math.max(
                0,
                Math.floor((now.getTime() - cycle.waitingSince.getTime()) / 60000),
              ),
            });
        }
      }
      if (!full) return result;
      after = lastId;
    }
  }
  async summary(current: AuthenticatedUser, filters: WaitingFilters = {}, now = new Date()) {
    await this.context(current);
    return this.prisma.$transaction(
      async (tx) => {
        const settings = await this.read(tx, current.tenantId);
        if (!settings.configuration.enabled) return { enabled: false, count: 0 };
        const rows = await this.pending(tx, current, settings.configuration, now, filters);
        return { enabled: true, count: rows.length };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }
  async claimAlerts(current: AuthenticatedUser, now = new Date()) {
    try {
      return await this.claimAlertsOnce(current, now);
    } catch (error) {
      if ((error as { code?: string }).code === "P2034") return { enabled: true, items: [] };
      throw error;
    }
  }
  private async claimAlertsOnce(current: AuthenticatedUser, now: Date) {
    await this.context(current);
    return this.prisma.$transaction(
      async (tx) => {
        const settings = await this.read(tx, current.tenantId, true);
        if (!settings.configuration.enabled) return { enabled: false, items: [] };
        const interval = settings.configuration.popupIntervalMinutes!;
        const [last] = await tx.$queryRaw<
          Array<{ last_presented_at: Date; configuration_revision: number }>
        >(
          Prisma.sql`SELECT last_presented_at,configuration_revision FROM trixus_chat_waiting.popup_checkpoints WHERE tenant_id=${current.tenantId} AND membership_id=${current.membershipId}`,
        );
        if (
          !popupIntervalElapsed(
            last?.last_presented_at ?? null,
            last?.configuration_revision ?? null,
            settings.revision,
            interval,
            now,
          )
        )
          return { enabled: true, items: [] };
        const pending = await this.pending(tx, current, settings.configuration, now, {}, true);
        const licensed = (
          await licensedChatRoutingMembers(tx, current.tenantId, [current.membershipId])
        ).has(current.membershipId);
        const memberships = await tx.departmentMembership.findMany({
          where: { tenantId: current.tenantId, membershipId: current.membershipId },
          select: { departmentId: true },
        });
        const departments = new Set(memberships.map((row) => row.departmentId));
        const rows = pending.filter(
          (row) =>
            (current.roleKey === "tenant_admin" && row.level === "supervision") ||
            (licensed &&
              (row.assignedMembershipId === current.membershipId ||
                (!row.assignedMembershipId &&
                  current.permissions?.includes("messages.send") &&
                  (!row.departmentId || departments.has(row.departmentId))))),
        );
        if (!rows.length) return { enabled: true, items: [] };
        const checkpoint = await tx.$queryRaw<Array<{ membership_id: string }>>(
          Prisma.sql`INSERT INTO trixus_chat_waiting.popup_checkpoints(tenant_id,membership_id,configuration_revision,last_presented_at)VALUES(${current.tenantId},${current.membershipId},${settings.revision},${now}) ON CONFLICT(tenant_id,membership_id)DO UPDATE SET configuration_revision=EXCLUDED.configuration_revision,last_presented_at=EXCLUDED.last_presented_at WHERE trixus_chat_waiting.popup_checkpoints.configuration_revision<>EXCLUDED.configuration_revision OR trixus_chat_waiting.popup_checkpoints.last_presented_at<=${new Date(now.getTime() - interval * 60000)} RETURNING membership_id`,
        );
        if (!checkpoint.length) return { enabled: true, items: [] };
        for (const row of rows) {
          const level =
            current.roleKey === "tenant_admin" && row.level === "supervision"
              ? "supervision"
              : "agent";
          await tx.$executeRaw(
            Prisma.sql`INSERT INTO trixus_chat_waiting.alert_receipts(tenant_id,membership_id,conversation_id,cycle_message_id,level,first_presented_at,last_presented_at)VALUES(${current.tenantId},${current.membershipId},${row.conversationId},${row.cycleMessageId},${level},${now},${now}) ON CONFLICT(tenant_id,membership_id,conversation_id,cycle_message_id,level)DO UPDATE SET last_presented_at=EXCLUDED.last_presented_at`,
          );
        }
        return {
          enabled: true,
          items: rows.map(
            ({
              cycleMessageId: _cycle,
              assignedMembershipId: _assigned,
              departmentId: _department,
              ...row
            }) => row,
          ),
          intervalMinutes: interval,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }
}
