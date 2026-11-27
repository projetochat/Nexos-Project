import { foldedSearchWhere } from "../common/search-where";
import { deleteTenantWithExclusiveLogins } from "../auth/provisioning/tenant-exclusive-login-cleanup.participant";
import {
  subscriptionCreateOptions,
  subscriptionCommercialSnapshot,
  assertSubscriptionTenantSlugAvailable,
  requestedSubscriptionTenantSlug,
} from "./subscription-create-options";
import { readOriginalAdministratorMembershipId } from "../auth/original-tenant-administrator";
import { readTableDictionaryCustomFields } from "./table-dictionary-fields";
import { TABLE_DICTIONARY_CATALOG } from "./table-dictionary.catalog";
import { cleanupTenantTelemetry } from "../telemetry/telemetry-lifecycle.participant";
import {
  commercialCustomerSelection,
  commercialCustomerView,
  nullableCommercialCustomerView,
  type CommercialClientSource,
} from "./commercial-customer";
import { resolveRootTenantRegistry, ROOT_TENANT_REGISTRY_KEY } from "../auth/root-tenant-registry";
import { UnifiedRootClientsService, rootClientSelection } from "./unified-root-clients.service";
import {
  consumeImpersonationHandoff,
  stopCurrentImpersonationSession,
  createImpersonationSession,
  stopImpersonationSession,
} from "../auth/provisioning/impersonation.participant";
import {
  replaceOwnPlatformPassword,
  provisionMissingAdministrator,
  updateAdministratorIdentity,
  revokeAdministratorCredentials,
  provisionLegacyAdministrator,
} from "../auth/provisioning/platform-administrator.participant";
import { cleanupTenantTaskExecutions } from "../tasks/tenant-task-cleanup.participant";
import { provisionSubscriptionAdministrator } from "../auth/provisioning/subscription-administrator";
import { ControlTenantConfigurationService } from "../control/control-tenant-configuration.service";
import { lockControlLifecycle } from "../control/control-lifecycle-lock";
import { ControlTenantsService } from "../control/control-tenants.service";
import { readControlPolicy } from "../control/control-policy";
import { assertLegacyControlAuthority } from "../control/legacy-control-boundary";
import { readProductLicenses } from "./product-license";
import { prepareComposition, planSnapshot, recordContractRevision } from "./commercial-composition";
import {
  BadRequestException,
  ForbiddenException,
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { readUnifiedLoginCounts } from "../login-metrics";
import { consolidateUnifiedLogins } from "./unified-login-volumetry";
import { compare, hash } from "bcryptjs";
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "crypto";
import { CampaignDispatchQueue } from "../campaigns/campaign-dispatch.queue";
import { readPositiveInteger } from "../campaigns/campaign-config";
import { AuthService } from "../auth/auth.service";
import type { AuthenticatedUser } from "../auth/auth.types";
import { TransactionalEmailService } from "../email/transactional-email.service";
import {
  MessageDirection,
  MessageStatus,
  Prisma,
  SubscriptionStatus,
  TenantStatus,
} from "../generated/prisma";
import {
  messageTrafficByHour,
  uniqueInboundContacts,
  uniqueInboundConversations,
} from "../operations/operations-metrics.service";
import {
  evolutionConfigFromEnv,
  assertEvolutionConfigured,
} from "../messaging/evolution/evolution.config";
import { PrismaService } from "../prisma/prisma.service";
import { LocationsService } from "../locations/locations.service";
import { MessagingOutboundQueue } from "../queue/messaging-outbound.queue";
import { RealtimeService } from "../realtime/realtime.service";
import { FileStorageProvider } from "../tickets/storage/file-storage.provider";
import { seedTenantRoles } from "./tenant-role-seed";
import { initializeTenantOnboarding } from "../onboarding/onboarding.persistence";
import { PlatformAuditService, sanitizeMetadata } from "./platform-audit.service";
import {
  coerceFeatures,
  coerceLimitOverrides,
  coerceLimits,
  PlanEntitlementService,
} from "./plan-entitlement.service";
import {
  optionalPlanStatus,
  optionalIdentifier,
  optionalSubscriptionStatus,
  optionalTenantStatus,
  optionalUuidLike,
  platformPagination,
  trimmedSearch,
} from "./platform-query";
import type {
  CancelSubscriptionDto,
  ChangePlatformPasswordDto,
  CreateInvoiceDto,
  CreatePlanDto,
  CreatePlatformClientDto,
  CreateSubscriptionDto,
  CreateCustomerSubscriptionDto,
  CreateTenantDto,
  ExchangeImpersonationHandoffDto,
  InvoiceStatusDto,
  PlatformListQueryDto,
  PlatformDashboardQueryDto,
  ReasonDto,
  StartImpersonationHandoffDto,
  StartImpersonationDto,
  TerminateTenantDto,
  UpdatePlanDto,
  UpdateInvoiceDto,
  UpdatePlatformClientDto,
  UpdatePlatformSettingsDto,
  UpdateSubscriptionDto,
  UpdateTenantAdministratorCredentialsDto,
  UpdateTenantConfigurationDto,
  UpdateTenantDto,
  UpdatePlatformDashboardConfigurationDto,
} from "./platform.dto";

const activeSubscriptionStatuses: SubscriptionStatus[] = [
  "TRIALING",
  "ACTIVE",
  "PAST_DUE",
  "SUSPENDED",
];

const PLATFORM_SETTINGS_KEY = "defaults";
const PLATFORM_DASHBOARD_SETTINGS_KEY = "platform_dashboard_configuration";
const PLATFORM_DASHBOARD_TIMEZONE = "America/Sao_Paulo";
const DEFAULT_TENANT_ADMIN_PASSWORD = "Trixus@2026";
const CAMPAIGN_MODULE_PERMISSION_IDS = [
  "campaigns.read",
  "campaigns.create",
  "campaigns.update",
  "campaigns.delete",
] as const;
const TICKET_MODULE_PERMISSION_IDS = [
  "tickets.read",
  "tickets.create",
  "tickets.update",
  "tickets.delete",
  // Mantido no catálogo por compatibilidade de rollback; também deve ser
  // revogado na tenant para não deixar um grant legado persistido.
  "chat.tickets.create",
] as const;
const DEFAULT_PLATFORM_SETTINGS = {
  defaultTrialDays: 14,
  defaultSubscriptionPeriodDays: 30,
  defaultCurrency: "BRL",
} as const;

const DEFAULT_PLATFORM_DASHBOARD_CONFIGURATION = {
  schemaVersion: 1,
  components: [
    dashboardComponent("kpis", "Indicadores", 0, "cards", 4, "records", "platformKpis"),
    dashboardComponent("traffic", "Tráfego de mensagens", 1, "line", 2, "messages", "hour"),
    dashboardComponent(
      "clientVolumetry",
      "Volumetria por cliente",
      2,
      "table",
      2,
      "records",
      "clientVolumetry",
    ),
    dashboardComponent(
      "volumeByClient",
      "Volume de mensagens por cliente",
      3,
      "columns",
      1,
      "messages",
      "clientVolume",
    ),
    dashboardComponent(
      "percentageByClient",
      "Mensagens por cliente",
      4,
      "donut",
      1,
      "messages",
      "clientPercentage",
      "percentage",
    ),
    dashboardComponent(
      "subscriptions",
      "Assinaturas por plano",
      5,
      "table",
      1,
      "records",
      "subscriptions",
    ),
    dashboardComponent("operation", "Operação", 6, "cards", 1, "records", "operation"),
  ],
} as const;

type ClientVolumetryCounts = {
  logins: number;
  instances: number;
  contacts: number;
  attendants: number;
  accessProfiles: number;
  departments: number;
  tags: number;
  quickReplies: number;
  customFields: number;
  schedules: number;
  campaigns: number;
};

const emptyClientVolumetryCounts = (): ClientVolumetryCounts => ({
  logins: 0,
  instances: 0,
  contacts: 0,
  attendants: 0,
  accessProfiles: 0,
  departments: 0,
  tags: 0,
  quickReplies: 0,
  customFields: 0,
  schedules: 0,
  campaigns: 0,
});

const tenantTransitions: Record<TenantStatus, TenantStatus[]> = {
  PROVISIONING: ["TRIAL", "ACTIVE", "SUSPENDED"],
  TRIAL: ["ACTIVE", "SUSPENDED"],
  ACTIVE: ["PAST_DUE", "SUSPENDED"],
  PAST_DUE: ["ACTIVE", "SUSPENDED"],
  SUSPENDED: ["ACTIVE", "TERMINATED"],
  TERMINATED: [],
};

@Injectable()
export class PlatformService {
  private static readonly MAX_TRACKED_HANDOFF_CODES = 1_000;
  private readonly failedHandoffAttempts = new Map<string, { count: number; resetAt: number }>();

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(PlatformAuditService) private readonly audit: PlatformAuditService,
    @Inject(PlanEntitlementService) private readonly entitlements: PlanEntitlementService,
    @Inject(ConfigService) private readonly config: ConfigService,
    @Inject(MessagingOutboundQueue) private readonly outboundQueue: MessagingOutboundQueue,
    @Inject(CampaignDispatchQueue) private readonly campaignQueue: CampaignDispatchQueue,
    @Inject(RealtimeService) private readonly realtime: RealtimeService,
    @Inject(FileStorageProvider) private readonly storage: FileStorageProvider,
    @Inject(AuthService) private readonly auth: AuthService,
    @Optional()
    @Inject(TransactionalEmailService)
    private readonly email?: TransactionalEmailService,
    @Optional()
    @Inject(LocationsService)
    private readonly locations?: LocationsService,
    @Optional()
    @Inject(ControlTenantsService)
    private readonly controlTenants?: ControlTenantsService,
  ) {}

  async tableDictionary(current: AuthenticatedUser) {
    const customFields = await readTableDictionaryCustomFields(this.prisma, current.tenantId);
    return { ...TABLE_DICTIONARY_CATALOG, customFields };
  }

  private get tenantControlConfiguration() {
    return new ControlTenantConfigurationService(this.prisma, this.audit, this.entitlements);
  }

  async changeOwnPassword(dto: ChangePlatformPasswordDto, current: AuthenticatedUser) {
    assertBcryptPasswordLength(dto.currentPassword);
    assertBcryptPasswordLength(dto.newPassword);
    assertBcryptPasswordLength(dto.confirmPassword);
    if (dto.newPassword !== dto.confirmPassword) {
      throw new BadRequestException("A confirmação da nova senha não confere.");
    }
    if (dto.newPassword === dto.currentPassword) {
      throw new BadRequestException("A nova senha deve ser diferente da senha atual.");
    }

    const changedAt = new Date();
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${current.userId}))`;
      const user = await tx.user.findFirst({
        where: { id: current.userId, status: "ACTIVE" },
        select: { id: true, passwordHash: true },
      });
      if (!user) {
        throw new NotFoundException("Usuário Platform ativo não encontrado.");
      }
      if (!(await compare(dto.currentPassword, user.passwordHash))) {
        throw new BadRequestException("Senha atual inválida.");
      }

      const revokedSessions = await replaceOwnPlatformPassword(
        tx,
        current.userId,
        dto.newPassword,
        changedAt,
      );
      await tx.platformAuditLog.create({
        data: {
          actorUserId: current.userId,
          actorPlatformRole: current.platformRole,
          action: "platform_user.password_changed",
          targetType: "platform_user",
          targetId: current.userId,
          metadataJson: { revokedSessionCount: revokedSessions.count },
        },
      });
      return { ok: true as const, sessionsRevoked: revokedSessions.count };
    });
  }

  async dashboard(query: PlatformDashboardQueryDto = {}) {
    const range = platformDashboardRange(query, PLATFORM_DASHBOARD_TIMEZONE);
    const { tenantId: rootTenantId } = await resolveRootTenantRegistry(this.config, this.prisma);
    const [clientProfiles, candidateTenants] = await Promise.all([
      this.prisma.customerCommercialProfile.findMany({
        orderBy: { customer: { name: "asc" } },
        include: { customer: { select: commercialCustomerSelection } },
      }),
      this.prisma.tenant.findMany({
        where: rootTenantId ? { id: { not: rootTenantId } } : {},
        orderBy: { name: "asc" },
        select: {
          id: true,
          name: true,
          subscriptions: {
            where: { clientId: { not: null } },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take: 1,
            select: { client: { include: { customer: { select: commercialCustomerSelection } } } },
          },
          customerCommercialProfile: {
            include: { customer: { select: commercialCustomerSelection } },
          },
        },
      }),
    ]);
    // Administrative metrics represent client tenants, never the registered platform root.
    // customerTenantId is deliberately not filtered: every canonical client belongs to the root.
    const tenants = candidateTenants.filter((tenant) => tenant.id !== rootTenantId);
    const nonRootClientIds = new Set(
      tenants.map(
        (tenant) => (tenant.subscriptions[0]?.client ?? tenant.customerCommercialProfile)?.id,
      ),
    );
    const clients = clientProfiles
      .filter(
        (profile) =>
          !rootTenantId || profile.tenantId !== rootTenantId || nonRootClientIds.has(profile.id),
      )
      .map(commercialCustomerView);
    const selectedClient = query.clientId
      ? clients.find((client) => client.id === query.clientId)
      : undefined;
    const selectedTenant = query.tenantId
      ? tenants.find((tenant) => tenant.id === query.tenantId)
      : undefined;
    const tenantClient = new Map(
      tenants.map((tenant) => [
        tenant.id,
        nullableCommercialCustomerView(
          tenant.subscriptions[0]?.client ?? tenant.customerCommercialProfile,
        ),
      ]),
    );
    if (query.clientId && !selectedClient) {
      throw new BadRequestException("Cliente do dashboard inválido.");
    }
    if (query.tenantId && !selectedTenant) {
      throw new BadRequestException("Tenant do dashboard inválida.");
    }
    if (
      selectedClient &&
      selectedTenant &&
      tenantClient.get(selectedTenant.id)?.id !== selectedClient.id
    ) {
      throw new BadRequestException("Cliente e tenant selecionados não estão vinculados.");
    }

    const tenantIds = selectedTenant
      ? [selectedTenant.id]
      : selectedClient
        ? tenants
            .filter((tenant) => tenantClient.get(tenant.id)?.id === selectedClient.id)
            .map((tenant) => tenant.id)
        : tenants.map((tenant) => tenant.id);
    const tenantWhere: Prisma.TenantWhereInput =
      selectedTenant || selectedClient
        ? { id: { in: tenantIds.length ? tenantIds : ["__platform_client_without_tenant__"] } }
        : rootTenantId
          ? { id: { not: rootTenantId } }
          : {};
    const scopedTenantRelation =
      selectedTenant || selectedClient
        ? {
            tenantId: { in: tenantIds.length ? tenantIds : ["__platform_client_without_tenant__"] },
          }
        : rootTenantId
          ? { tenantId: { not: rootTenantId } }
          : {};
    const invoiceWhere: Prisma.InvoiceWhereInput =
      selectedTenant || selectedClient
        ? {
            tenantId: { in: tenantIds.length ? tenantIds : ["__platform_client_without_tenant__"] },
          }
        : rootTenantId
          ? { OR: [{ tenantId: null }, { tenantId: { not: rootTenantId } }] }
          : {};
    const subscriptionWhere: Prisma.TenantSubscriptionWhereInput =
      selectedTenant || selectedClient
        ? {
            tenantId: { in: tenantIds.length ? tenantIds : ["__platform_client_without_tenant__"] },
          }
        : rootTenantId
          ? { OR: [{ tenantId: null }, { tenantId: { not: rootTenantId } }] }
          : {};
    const messageWhere: Prisma.MessageWhereInput = {
      ...scopedTenantRelation,
      direction: { in: [MessageDirection.INBOUND, MessageDirection.OUTBOUND] },
      type: { not: "SYSTEM" },
      status: { not: MessageStatus.FAILED },
      createdAt: { gte: range.start, lt: range.end },
      conversation: { archivedAt: null },
    };
    const campaignWhere: Prisma.CampaignWhereInput = {
      ...scopedTenantRelation,
      archivedAt: null,
      createdAt: { gte: range.start, lt: range.end },
    };

    const [
      activeTenants,
      trialTenants,
      suspendedTenants,
      activeUsers,
      activeInstances,
      messagesThisPeriod,
      campaignsThisPeriod,
      openTickets,
      openInvoices,
      overdueInvoices,
      plans,
      messages,
    ] = await this.prisma.$transaction([
      this.prisma.tenant.count({ where: { ...tenantWhere, status: "ACTIVE" } }),
      this.prisma.tenant.count({ where: { ...tenantWhere, status: "TRIAL" } }),
      this.prisma.tenant.count({ where: { ...tenantWhere, status: "SUSPENDED" } }),
      this.prisma.tenantMembership.count({
        where: { ...scopedTenantRelation, status: "ACTIVE", user: { status: "ACTIVE" } },
      }),
      this.prisma.messagingConnection.count({
        where: {
          ...scopedTenantRelation,
          archivedAt: null,
          serviceEnabled: true,
          status: { not: "REMOVED" },
        },
      }),
      this.prisma.message.count({ where: messageWhere }),
      this.prisma.campaign.count({ where: campaignWhere }),
      this.prisma.ticket.count({
        where: {
          ...scopedTenantRelation,
          archivedAt: null,
          status: { notIn: ["FECHADO", "CANCELADO"] },
        },
      }),
      this.prisma.invoice.count({ where: { ...invoiceWhere, status: "OPEN" } }),
      this.prisma.invoice.count({ where: { ...invoiceWhere, status: "OVERDUE" } }),
      this.prisma.plan.findMany({
        where: { status: { not: "ARCHIVED" } },
        orderBy: { name: "asc" },
        select: {
          id: true,
          code: true,
          name: true,
          _count: { select: { subscriptions: { where: subscriptionWhere } } },
        },
      }),
      this.prisma.message.findMany({
        where: messageWhere,
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: {
          createdAt: true,
          direction: true,
          type: true,
          tenantId: true,
          conversation: { select: { id: true, contactId: true } },
        },
      }),
    ]);

    const volumeByClient = new Map<
      string,
      { clientId: string | null; clientName: string; total: number }
    >();
    if (selectedTenant) {
      const resolvedClient = tenantClient.get(selectedTenant.id);
      const client = resolvedClient
        ? { clientId: resolvedClient.id, clientName: resolvedClient.name }
        : { clientId: null, clientName: "Sem cliente" };
      volumeByClient.set(client.clientId ?? "__without_client__", { ...client, total: 0 });
    } else if (selectedClient) {
      volumeByClient.set(selectedClient.id, {
        clientId: selectedClient.id,
        clientName: selectedClient.name,
        total: 0,
      });
    } else {
      for (const client of clients) {
        volumeByClient.set(client.id, {
          clientId: client.id,
          clientName: client.name,
          total: 0,
        });
      }
      if (tenants.some((tenant) => !tenantClient.get(tenant.id))) {
        volumeByClient.set("__without_client__", {
          clientId: null,
          clientName: "Sem cliente",
          total: 0,
        });
      }
    }
    for (const message of messages) {
      const resolvedClient = tenantClient.get(message.tenantId);
      const client = resolvedClient
        ? { clientId: resolvedClient.id, clientName: resolvedClient.name }
        : { clientId: null, clientName: "Sem cliente" };
      const key = client.clientId ?? "__without_client__";
      const current = volumeByClient.get(key) ?? { ...client, total: 0 };
      current.total += 1;
      volumeByClient.set(key, current);
    }
    const messageVolumeByClient = [...volumeByClient.values()].sort(
      (left, right) => right.total - left.total || left.clientName.localeCompare(right.clientName),
    );
    const percentageTotal = messageVolumeByClient.reduce((sum, item) => sum + item.total, 0);
    const messagePercentageByClient = exactPercentages(messageVolumeByClient, percentageTotal);

    const volumetryWhere = scopedTenantRelation;
    const [
      instancesByTenant,
      contactsByTenant,
      attendantsByTenant,
      accessProfilesByTenant,
      departmentsByTenant,
      tagsByTenant,
      quickRepliesByTenant,
      customFieldsByTenant,
      schedulesByTenant,
      campaignsByTenant,
      loginsByTenant,
    ] = await this.prisma.$transaction([
      this.prisma.messagingConnection.groupBy({
        by: ["tenantId"],
        orderBy: { tenantId: "asc" },
        where: { ...volumetryWhere, archivedAt: null, status: { not: "REMOVED" } },
        _count: { _all: true },
      }),
      this.prisma.contact.groupBy({
        by: ["tenantId"],
        orderBy: { tenantId: "asc" },
        where: {
          ...volumetryWhere,
          archivedAt: null,
          NOT: { normalizedPhone: { startsWith: "group:" } },
        },
        _count: { _all: true },
      }),
      this.prisma.tenantMembership.groupBy({
        by: ["tenantId"],
        orderBy: { tenantId: "asc" },
        where: {
          ...volumetryWhere,
          status: "ACTIVE",
          user: { status: "ACTIVE" },
          role: { active: true, key: { not: "customer_portal" } },
        },
        _count: { _all: true },
      }),
      this.prisma.role.groupBy({
        by: ["tenantId"],
        orderBy: { tenantId: "asc" },
        where: { ...volumetryWhere, active: true, key: { not: "customer_portal" } },
        _count: { _all: true },
      }),
      this.prisma.department.groupBy({
        by: ["tenantId"],
        orderBy: { tenantId: "asc" },
        where: volumetryWhere,
        _count: { _all: true },
      }),
      this.prisma.tag.groupBy({
        by: ["tenantId"],
        orderBy: { tenantId: "asc" },
        where: { ...volumetryWhere, archivedAt: null },
        _count: { _all: true },
      }),
      this.prisma.quickReply.groupBy({
        by: ["tenantId"],
        orderBy: { tenantId: "asc" },
        where: { ...volumetryWhere, archivedAt: null },
        _count: { _all: true },
      }),
      this.prisma.contactCustomField.groupBy({
        by: ["tenantId"],
        orderBy: { tenantId: "asc" },
        where: { ...volumetryWhere, archivedAt: null },
        _count: { _all: true },
      }),
      this.prisma.schedule.groupBy({
        by: ["tenantId"],
        orderBy: { tenantId: "asc" },
        where: volumetryWhere,
        _count: { _all: true },
      }),
      this.prisma.campaign.groupBy({
        by: ["tenantId"],
        orderBy: { tenantId: "asc" },
        where: { ...volumetryWhere, archivedAt: null },
        _count: { _all: true },
      }),
      this.prisma.platformAuditLog.groupBy({
        by: ["tenantId"],
        orderBy: { tenantId: "asc" },
        where: {
          action: "auth.tenant.login",
          targetType: "auth_session",
          tenantId: { in: tenantIds },
          createdAt: { gte: range.start, lt: range.end },
        },
        _count: { _all: true },
      }),
    ]);
    const countsByTenant = new Map<string, ClientVolumetryCounts>();
    const applyCounts = (rows: unknown, metric: keyof ClientVolumetryCounts) => {
      for (const row of rows as Array<{ tenantId: string; _count: { _all: number } }>) {
        const counts = countsByTenant.get(row.tenantId) ?? emptyClientVolumetryCounts();
        counts[metric] = row._count._all;
        countsByTenant.set(row.tenantId, counts);
      }
    };
    applyCounts(loginsByTenant, "logins");
    applyCounts(instancesByTenant, "instances");
    applyCounts(contactsByTenant, "contacts");
    applyCounts(attendantsByTenant, "attendants");
    applyCounts(accessProfilesByTenant, "accessProfiles");
    applyCounts(departmentsByTenant, "departments");
    applyCounts(tagsByTenant, "tags");
    applyCounts(quickRepliesByTenant, "quickReplies");
    applyCounts(customFieldsByTenant, "customFields");
    applyCounts(schedulesByTenant, "schedules");
    applyCounts(campaignsByTenant, "campaigns");

    const clientVolumetryRows = new Map<
      string,
      ClientVolumetryCounts & { clientId: string | null; clientName: string }
    >();
    if (selectedClient) {
      clientVolumetryRows.set(selectedClient.id, {
        clientId: selectedClient.id,
        clientName: selectedClient.name,
        ...emptyClientVolumetryCounts(),
      });
    } else if (!selectedTenant) {
      for (const client of clients) {
        clientVolumetryRows.set(client.id, {
          clientId: client.id,
          clientName: client.name,
          ...emptyClientVolumetryCounts(),
        });
      }
    }
    for (const tenant of tenants.filter(
      (item) => tenantIds.includes(item.id) && item.id !== rootTenantId,
    )) {
      const client = tenantClient.get(tenant.id);
      const key = client?.id ?? "__without_client__";
      const current = clientVolumetryRows.get(key) ?? {
        clientId: client?.id ?? null,
        clientName: client?.name ?? "Sem cliente",
        ...emptyClientVolumetryCounts(),
      };
      const tenantCounts = countsByTenant.get(tenant.id) ?? emptyClientVolumetryCounts();
      for (const metric of Object.keys(tenantCounts) as Array<keyof ClientVolumetryCounts>) {
        current[metric] += tenantCounts[metric];
      }
      clientVolumetryRows.set(key, current);
    }
    const clientVolumetry = [...clientVolumetryRows.values()].sort((left, right) =>
      left.clientName.localeCompare(right.clientName, "pt-BR"),
    );
    const clientVolumetryTotals = clientVolumetry.reduce<ClientVolumetryCounts>((totals, row) => {
      for (const metric of Object.keys(totals) as Array<keyof ClientVolumetryCounts>) {
        totals[metric] += row[metric];
      }
      return totals;
    }, emptyClientVolumetryCounts());

    const unifiedLogins = await readUnifiedLoginCounts(
      this.prisma,
      this.config,
      tenants.filter((tenant) => tenant.id !== rootTenantId).map(({ id, name }) => ({ id, name })),
      range.start,
      range.end,
    );
    const unifiedVolumetry = consolidateUnifiedLogins(
      clientVolumetry,
      clientVolumetryTotals,
      tenants
        .filter((tenant) => tenantIds.includes(tenant.id) && tenant.id !== rootTenantId)
        .map((tenant) => ({
          tenantId: tenant.id,
          clientId: tenantClient.get(tenant.id)?.id ?? null,
        })),
      unifiedLogins,
    );

    let drillDown:
      | {
          messagesByTenant: Array<{
            tenantId: string;
            tenantName: string;
            clientId: string | null;
            total: number;
          }>;
          volumetryByTenant: Array<{
            tenantId: string;
            tenantName: string;
            clientId: string | null;
            counts: Omit<ClientVolumetryCounts, "logins"> & { logins: number | null };
          }>;
          subscriptionsByTenant: Array<{
            planId: string;
            tenantId: string | null;
            tenantName: string;
            total: number;
          }>;
        }
      | undefined;
    if (query.includeDrillDown === "true") {
      const selectedTenants = tenants.filter(
        (tenant) => tenantIds.includes(tenant.id) && tenant.id !== rootTenantId,
      );
      const messageCounts = new Map<string, number>();
      for (const message of messages)
        messageCounts.set(message.tenantId, (messageCounts.get(message.tenantId) ?? 0) + 1);
      const tenantRows = selectedTenants.map((tenant) => ({
        clientId: tenant.id,
        clientName: tenant.name,
        ...(countsByTenant.get(tenant.id) ?? emptyClientVolumetryCounts()),
      }));
      const tenantTotals = tenantRows.reduce((totals, row) => {
        for (const metric of Object.keys(totals) as Array<keyof ClientVolumetryCounts>)
          totals[metric] += row[metric];
        return totals;
      }, emptyClientVolumetryCounts());
      const unifiedTenants = consolidateUnifiedLogins(
        tenantRows,
        tenantTotals,
        selectedTenants.map((tenant) => ({ tenantId: tenant.id, clientId: tenant.id })),
        unifiedLogins,
      );
      const subscriptions = await this.prisma.tenantSubscription.groupBy({
        by: ["planId", "tenantId"],
        where: { AND: [subscriptionWhere, { plan: { status: { not: "ARCHIVED" } } }] },
        _count: { _all: true },
      });
      drillDown = {
        messagesByTenant: selectedTenants.map((tenant) => ({
          tenantId: tenant.id,
          tenantName: tenant.name,
          clientId: tenantClient.get(tenant.id)?.id ?? null,
          total: messageCounts.get(tenant.id) ?? 0,
        })),
        volumetryByTenant: unifiedTenants.rows.map((row) => {
          const { clientId: tenantId, clientName: tenantName, ...counts } = row;
          return { tenantId, tenantName, clientId: tenantClient.get(tenantId)?.id ?? null, counts };
        }),
        subscriptionsByTenant: subscriptions.map((row) => ({
          planId: row.planId,
          tenantId: row.tenantId,
          tenantName:
            selectedTenants.find((tenant) => tenant.id === row.tenantId)?.name ?? "Sem tenant",
          total: row._count._all,
        })),
      };
    }

    return {
      drillDownSupported: true,
      ...(drillDown ? { drillDown } : {}),
      range: {
        start: range.start.toISOString(),
        end: range.end.toISOString(),
        timezone: PLATFORM_DASHBOARD_TIMEZONE,
      },
      filters: {
        clients: clients.map((client) => ({
          id: client.id,
          name: client.name,
          tenantId: client.tenantId,
        })),
        tenants: tenants
          .filter((tenant) => tenant.id !== rootTenantId)
          .map((tenant) => ({
            id: tenant.id,
            name: tenant.name,
            clientId: tenantClient.get(tenant.id)?.id ?? null,
            clientName: tenantClient.get(tenant.id)?.name ?? "Sem cliente",
          })),
      },
      kpis: {
        activeTenants,
        trialTenants,
        suspendedTenants,
        activeUsers,
        activeInstances,
        messagesThisPeriod,
        campaignsThisPeriod,
        openInvoices,
      },
      charts: {
        messagesByHour: messageTrafficByHour(messages, PLATFORM_DASHBOARD_TIMEZONE),
        messageContactsTotal: uniqueInboundContacts(messages),
        messageAttendancesTotal: uniqueInboundConversations(messages),
        messageVolumeByClient,
        messagePercentageByClient,
      },
      subscriptionsByPlan: plans.map((plan) => ({
        planId: plan.id,
        code: plan.code,
        name: plan.name,
        subscriptions: plan._count.subscriptions,
      })),
      operation: { openTickets, openInvoices, overdueInvoices },
      clientVolumetry: unifiedVolumetry,
      semantics: {
        filters:
          "Todas as métricas excluem a tenant raiz registrada. Cliente e tenant restringem as tenants clientes; período restringe apenas métricas temporais.",
        activeInstances: "archivedAt nulo, serviceEnabled true e status diferente de REMOVED.",
        messages:
          "INBOUND e OUTBOUND, exceto tipo SYSTEM, status FAILED e conversas arquivadas; America/Sao_Paulo.",
        logins:
          unifiedLogins.status === "disabled"
            ? "Logins internos concluídos registrados na auditoria deste ambiente; período America/Sao_Paulo. Exclui refresh, Portal do Cliente, Platform e impersonação; não reconstrói histórico anterior."
            : "Logins internos consolidados entre Localhost, HML e produção a partir da instrumentação de cada origem; período America/Sao_Paulo e atualização eventual. Exclui refresh, Portal do Cliente, Platform e impersonação; ausência de cobertura ou ambiguidade não representa zero.",
        clientGrouping:
          "Tenant sem cliente é agrupada como Sem cliente; cliente sem tenant tem volume zero.",
        clientVolumetry:
          "Cadastros vigentes são contados por tenant e consolidados por cliente, excluindo a tenant raiz registrada; o período restringe somente Logins nesta tabela.",
      },
      scope: { clientId: query.clientId ?? null, tenantId: query.tenantId ?? null, tenantIds },
      // Compatibilidade com consumidores anteriores durante a migração do Dashboard Platform.
      activeTenants,
      trialTenants,
      suspendedTenants,
      activeUsers,
      activeConnections: activeInstances,
      messagesThisPeriod,
      campaignsThisPeriod,
      openTickets,
      openInvoices,
      overdueInvoices,
    };
  }

  async dashboardConfiguration(current: AuthenticatedUser) {
    const row = await this.prisma.platformSetting.findUnique({
      where: { key: PLATFORM_DASHBOARD_SETTINGS_KEY },
      select: { value: true, updatedAt: true },
    });
    const stored = readStoredPlatformDashboardConfiguration(row?.value);
    return {
      configuration: mergePlatformDashboardNativeAdditions(
        stored?.configuration ?? DEFAULT_PLATFORM_DASHBOARD_CONFIGURATION,
      ),
      version: stored?.version ?? 0,
      updatedAt: row?.updatedAt ?? null,
      canUpdate: current.platformPermissions?.includes("platform.dashboard.configure") === true,
    };
  }

  async updateDashboardConfiguration(
    dto: UpdatePlatformDashboardConfigurationDto,
    current: AuthenticatedUser,
  ) {
    const configuration = validatePlatformDashboardConfiguration(dto.configuration);
    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw(
        Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${PLATFORM_DASHBOARD_SETTINGS_KEY}))`,
      );
      const existing = await tx.platformSetting.findUnique({
        where: { key: PLATFORM_DASHBOARD_SETTINGS_KEY },
        select: { value: true, updatedAt: true },
      });
      const stored = readStoredPlatformDashboardConfiguration(existing?.value);
      const currentVersion = stored?.version ?? 0;
      if (dto.version !== currentVersion) {
        throw new ConflictException({
          code: "PLATFORM_DASHBOARD_CONFIGURATION_CONFLICT",
          message: "O Dashboard Platform foi alterado por outro usuário.",
          current: {
            version: currentVersion,
            updatedAt: existing?.updatedAt ?? null,
          },
        });
      }
      const version = currentVersion + 1;
      const value = { configuration, version } satisfies Record<string, unknown>;
      const setting = existing
        ? await tx.platformSetting.update({
            where: { key: PLATFORM_DASHBOARD_SETTINGS_KEY },
            data: {
              value: value as Prisma.InputJsonValue,
              updatedByUserId: current.userId,
            },
            select: { updatedAt: true },
          })
        : await tx.platformSetting.create({
            data: {
              key: PLATFORM_DASHBOARD_SETTINGS_KEY,
              value: value as Prisma.InputJsonValue,
              updatedByUserId: current.userId,
            },
            select: { updatedAt: true },
          });
      await tx.platformAuditLog.create({
        data: {
          actorUserId: current.userId,
          actorPlatformRole: current.platformRole,
          action: "platform.dashboard.configuration.updated",
          targetType: "platform_dashboard_configuration",
          targetId: PLATFORM_DASHBOARD_SETTINGS_KEY,
          metadataJson: {
            previousVersion: currentVersion,
            version,
            componentCount: configuration.components.length,
          },
        },
      });
      return { configuration, version, updatedAt: setting.updatedAt };
    });
    return { ...result, canUpdate: true };
  }

  async listClients(query: PlatformListQueryDto, actor?: AuthenticatedUser) {
    const rootId = await this.unifiedClients.root(this.prisma, actor);
    const { page, pageSize, skip } = platformPagination(query);
    const q = trimmedSearch(query);
    const status = ["ACTIVE", "SUSPENDED", "CANCELLED", "PROSPECTING"].includes(query.status ?? "")
      ? (query.status as "ACTIVE" | "SUSPENDED" | "CANCELLED" | "PROSPECTING")
      : undefined;
    const city = query.city?.trim();
    const state = query.state?.trim().toUpperCase();
    const where: Prisma.CustomerCommercialProfileWhereInput = await foldedSearchWhere(
      this.prisma,
      "CustomerCommercialProfile",
      { tenantId: rootId, tenantField: "customerTenantId" },
      {
        customerTenantId: rootId,
        ...(status ? { status } : {}),
        ...(city ? { customer: { city: { equals: city, mode: "insensitive" } } } : {}),
        ...(state
          ? { customer: { city: city ? { equals: city, mode: "insensitive" } : undefined, state } }
          : {}),
        ...(q
          ? {
              OR: [
                { customer: { name: { contains: q, mode: "insensitive" } } },
                { customer: { document: { contains: q.replace(/\D/g, "") } } },
                { responsibleName: { contains: q, mode: "insensitive" } },
                { responsibleEmail: { contains: q, mode: "insensitive" } },
              ],
            }
          : {}),
      },
    );
    const [items, total] = await this.prisma.$transaction([
      this.prisma.customerCommercialProfile.findMany({
        where,
        skip,
        take: pageSize,
        orderBy: { registeredAt: "desc" },
        include: {
          tenant: { select: { id: true, name: true, slug: true, status: true } },
          customer: { select: commercialCustomerSelection },
          _count: { select: { subscriptions: true } },
        },
      }),
      this.prisma.customerCommercialProfile.count({ where }),
    ]);
    return paginated(items.map(commercialCustomerView), total, page, pageSize);
  }

  async customerCommercialProfile(customerId: string, current: AuthenticatedUser) {
    const owner = await this.unifiedClients.root(this.prisma, current);
    const profile = await this.prisma.customerCommercialProfile.findUnique({
      where: { customerTenantId_customerId: { customerTenantId: owner, customerId } },
      include: { customer: { select: commercialCustomerSelection } },
    });
    if (!profile) throw new NotFoundException("Perfil comercial não encontrado para este cliente.");
    return commercialCustomerView(profile);
  }
  async updateCustomerCommercialProfile(
    customerId: string,
    dto: UpdatePlatformClientDto,
    current: AuthenticatedUser,
  ) {
    const profile = await this.customerCommercialProfile(customerId, current);
    return this.updateClient(profile.id, dto, current);
  }
  private get unifiedClients() {
    return new UnifiedRootClientsService(this.prisma, this.config);
  }
  async clientCustomerOptions(query: PlatformListQueryDto, current: AuthenticatedUser) {
    return this.unifiedClients.options(query, current);
  }
  async createClient(dto: CreatePlatformClientDto, current: AuthenticatedUser) {
    return this.unifiedClients.register(dto, current);
  }

  async updateClient(id: string, dto: UpdatePlatformClientDto, current: AuthenticatedUser) {
    if (
      ["name", "document", "cityId", "city", "state", "country", "notes"].some(
        (key) => dto[key as keyof UpdatePlatformClientDto] !== undefined,
      )
    )
      throw new BadRequestException(
        "Edite os dados cadastrais em Cadastros → Geral → Clientes. A Central altera somente a relação comercial e o responsável pelo acesso.",
      );
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${ROOT_TENANT_REGISTRY_KEY}))`;
      const existing = await tx.customerCommercialProfile.findUnique({ where: { id } });
      if (!existing) throw new NotFoundException("Cliente não encontrado.");
      const status = dto.status ?? existing.status;
      const responsibleName =
        dto.responsibleName === undefined ? existing.responsibleName : dto.responsibleName.trim();
      const responsibleEmail =
        dto.responsibleEmail === undefined
          ? existing.responsibleEmail
          : dto.responsibleEmail.trim().toLowerCase();
      if (status !== "PROSPECTING" && (!responsibleName || !responsibleEmail))
        throw new BadRequestException("Informe o responsável e o e-mail para o acesso da tenant.");
      if (responsibleEmail && !isValidRequiredEmail(responsibleEmail))
        throw new BadRequestException("Informe um e-mail válido para o responsável pelo acesso.");
      if (status !== "PROSPECTING") {
        const link = await this.unifiedClients.assertLinked(tx, id);
        if (!link.customer.city || !link.customer.state)
          throw new BadRequestException("Complete a cidade e a UF no cadastro Geral.");
      }
      const client = await tx.customerCommercialProfile.update({
        where: { id },
        data: {
          responsibleName,
          responsibleEmail,
          status,
          registeredAt: dto.registeredAt ? new Date(dto.registeredAt) : undefined,
        },
      });
      await tx.platformAuditLog.create({
        data: {
          actorUserId: current.userId,
          actorPlatformRole: current.platformRole,
          action: "platform_client.updated",
          targetType: "platform_client",
          targetId: id,
          tenantId: client.tenantId,
        },
      });
      return client;
    });
  }

  private locationService() {
    if (!this.locations) {
      throw new Error("LocationsService não está disponível.");
    }
    return this.locations;
  }

  async cancelClient(id: string, current: AuthenticatedUser) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.customerCommercialProfile.findUnique({ where: { id } });
      if (!existing) throw new NotFoundException("Cliente não encontrado.");
      const client = await tx.customerCommercialProfile.update({
        where: { id },
        data: { status: "CANCELLED" },
      });
      await tx.platformAuditLog.create({
        data: {
          actorUserId: current.userId,
          actorPlatformRole: current.platformRole,
          action: "platform_client.cancelled",
          targetType: "platform_client",
          targetId: id,
          tenantId: client.tenantId,
          metadataJson: { previousStatus: existing.status },
        },
      });
      return client;
    });
  }

  async deleteClient(id: string, current: AuthenticatedUser) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${ROOT_TENANT_REGISTRY_KEY}))`;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${id}))`;
        const existing = await tx.customerCommercialProfile.findUnique({
          where: { id },
          include: {
            _count: { select: { subscriptions: true } },
            customer: { select: commercialCustomerSelection },
          },
        });
        if (!existing) throw new NotFoundException("Cliente não encontrado.");
        if (existing._count.subscriptions > 0) {
          throw new ConflictException(
            "O cliente possui assinaturas vinculadas e não pode ser excluído. Cancele-o para preservar o histórico.",
          );
        }

        if (existing.tenantId)
          throw new ConflictException(
            "O cliente possui uma tenant vinculada. Cancele a relação para preservar o histórico.",
          );
        await tx.customerCommercialProfile.delete({ where: { id } });
        await tx.platformAuditLog.create({
          data: {
            actorUserId: current.userId,
            actorPlatformRole: current.platformRole,
            action: "platform_client.deleted",
            targetType: "platform_client",
            targetId: id,
            tenantId: existing.tenantId,
            metadataJson: {
              name: existing.customer.name,
              document: existing.customer.document,
              previousStatus: existing.status,
            },
          },
        });
        return { id, deleted: true };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
        throw new ConflictException(
          "O cliente possui vínculos comerciais ou operacionais e não pode mais ser excluído.",
        );
      }
      throw error;
    }
  }

  async listTenants(query: PlatformListQueryDto) {
    const { page, pageSize, skip } = platformPagination(query);
    const q = trimmedSearch(query);
    const status = optionalTenantStatus(query.status);
    const planId = optionalIdentifier(query.planId, "planId");
    const createdAt =
      query.dateFrom || query.dateTo ? dateRange(query.dateFrom, query.dateTo) : null;
    const legacyCreatedAt = query.createdAt ? new Date(query.createdAt) : undefined;
    const legacyCreatedBefore = legacyCreatedAt
      ? new Date(
          legacyCreatedAt.getFullYear(),
          legacyCreatedAt.getMonth(),
          legacyCreatedAt.getDate() + 1,
        )
      : undefined;
    const where: Prisma.TenantWhereInput = await foldedSearchWhere(
      this.prisma,
      "Tenant",
      { globalCatalog: true },
      {
        ...(status ? { status } : {}),
        ...(planId ? { subscriptions: { some: { planId } } } : {}),
        ...(createdAt
          ? { createdAt }
          : legacyCreatedAt
            ? { createdAt: { gte: legacyCreatedAt, lt: legacyCreatedBefore } }
            : {}),
        ...(q
          ? {
              OR: [
                { name: { contains: q, mode: "insensitive" } },
                { slug: { contains: q, mode: "insensitive" } },
                { responsibleName: { contains: q, mode: "insensitive" } },
                { responsibleEmail: { contains: q, mode: "insensitive" } },
                {
                  subscriptions: {
                    some: { client: { customer: { name: { contains: q, mode: "insensitive" } } } },
                  },
                },
                {
                  subscriptions: {
                    some: {
                      client: { responsibleName: { contains: q, mode: "insensitive" } },
                    },
                  },
                },
                {
                  customerCommercialProfile: {
                    customer: { name: { contains: q, mode: "insensitive" } },
                  },
                },
                {
                  customerCommercialProfile: {
                    responsibleName: { contains: q, mode: "insensitive" },
                  },
                },
              ],
            }
          : {}),
      },
    );
    const [items, total] = await this.prisma.$transaction([
      this.prisma.tenant.findMany({
        where,
        skip,
        take: pageSize,
        orderBy: { createdAt: "desc" },
        include: {
          subscriptions: {
            orderBy: { createdAt: "desc" },
            take: 1,
            include: {
              plan: true,
              client: { include: { customer: { select: commercialCustomerSelection } } },
            },
          },
          customerCommercialProfile: {
            include: { customer: { select: commercialCustomerSelection } },
          },
          _count: { select: { users: true, messagingConnections: true } },
        },
      }),
      this.prisma.tenant.count({ where }),
    ]);
    return paginated(
      items.map((tenant) => serializeTenant(tenant)),
      total,
      page,
      pageSize,
    );
  }

  async tenantDetail(id: string) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id },
      include: {
        subscriptions: {
          orderBy: { createdAt: "desc" },
          take: 3,
          include: {
            plan: true,
            client: { include: { customer: { select: commercialCustomerSelection } } },
          },
        },
        users: {
          select: {
            id: true,
            status: true,
            presentationName: true,
            createdAt: true,
            updatedAt: true,
            user: {
              select: {
                id: true,
                email: true,
                avatarUrl: true,
                keepSidebarCollapsed: true,
                status: true,
                platformRole: true,
              },
            },
            role: { select: { id: true, key: true, name: true } },
            departments: { include: { department: true } },
          },
          take: 20,
          orderBy: { createdAt: "desc" },
        },
        departments: { take: 20, orderBy: { name: "asc" } },
        messagingConnections: { take: 20, orderBy: { createdAt: "desc" } },
        invoices: { take: 10, orderBy: { createdAt: "desc" } },
        auditLogs: { take: 20, orderBy: { createdAt: "desc" } },
      },
    });
    if (!tenant) throw new NotFoundException("Tenant não encontrado.");
    return {
      ...serializeTenant(tenant),
      usage: await this.entitlements.getUsage(id),
      detail: tenant,
    };
  }

  async updateTenantAdministratorCredentials(
    id: string,
    dto: UpdateTenantAdministratorCredentialsDto,
    current: AuthenticatedUser,
  ) {
    if (dto.newPassword !== undefined) assertBcryptPasswordLength(dto.newPassword);
    const responsibleName = dto.responsibleName.trim();
    const responsibleEmail = dto.responsibleEmail.toLowerCase().trim();
    const passwordHash = dto.newPassword ? await hash(dto.newPassword, 12) : undefined;
    const credentialsUpdatedAt = new Date();

    try {
      return await this.prisma.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${id}))`;
          await tx.$queryRaw(Prisma.sql`SELECT id FROM public.tenants WHERE id=${id} FOR UPDATE`);
          const tenant = await tx.tenant.findUnique({
            where: { id },
            include: {
              users: {
                where: { role: { key: "tenant_admin" } },
                include: {
                  user: {
                    include: {
                      memberships: { select: { tenantId: true, status: true } },
                    },
                  },
                },
              },
            },
          });
          if (!tenant) throw new NotFoundException("Tenant não encontrado.");
          if (tenant.status !== "ACTIVE") {
            throw new BadRequestException(
              "As credenciais do administrador só podem ser gerenciadas em uma Tenant ativa.",
            );
          }
          const originalAdministratorId = await readOriginalAdministratorMembershipId(tx, id);
          const originalAdministrator = tenant.users.find(
            (member) => member.id === originalAdministratorId,
          );
          if (tenant.users.length > 0 && !originalAdministrator) {
            throw new ConflictException(
              "O administrador original não pôde ser validado. Revise o vínculo antes de alterar as credenciais.",
            );
          }

          if (!originalAdministrator) {
            if (!passwordHash && this.tenantAdministratorInvitationEmailEnabled()) {
              throw new BadRequestException(
                "Informe uma senha inicial ou utilize o fluxo de convite do administrador.",
              );
            }
            const emailOwner = await tx.user.findUnique({
              where: { email: responsibleEmail },
              select: { id: true },
            });
            if (emailOwner) {
              throw new ConflictException(
                "O e-mail informado já pertence a outro usuário e não pode ser assumido por esta Tenant.",
              );
            }
            const administratorRole = await tx.role.findFirst({
              where: { tenantId: id, key: "tenant_admin" },
              select: { id: true },
            });
            if (!administratorRole) {
              throw new ConflictException(
                "O perfil de administrador da Tenant não foi encontrado.",
              );
            }
            const initialPasswordHash =
              passwordHash ?? (await hash(DEFAULT_TENANT_ADMIN_PASSWORD, 12));
            const { administratorUser, membership, revokedInvitations } =
              await provisionMissingAdministrator(
                tx,
                id,
                administratorRole.id,
                responsibleName,
                responsibleEmail,
                initialPasswordHash,
                credentialsUpdatedAt,
              );
            const updatedTenant = await tx.tenant.update({
              where: { id },
              data: {
                responsibleName,
                responsibleEmail,
                technicalEmail: responsibleEmail,
                authRevokedAt: credentialsUpdatedAt,
              },
            });
            await tx.platformAuditLog.create({
              data: {
                actorUserId: current.userId,
                actorPlatformRole: current.platformRole,
                action: "tenant.administrator_credentials.provisioned",
                targetType: "tenant_administrator",
                targetId: administratorUser.id,
                tenantId: id,
                impersonationSessionId: current.impersonationSessionId,
                metadataJson: {
                  membershipId: membership.id,
                  legacyInvitationConverted: true,
                  revokedInvitationCount: revokedInvitations.count,
                  passwordChangeRequired: true,
                },
              },
            });
            return {
              ok: true,
              responsibleName: updatedTenant.responsibleName,
              responsibleEmail: updatedTenant.responsibleEmail,
              credentialsUpdatedAt,
            };
          }

          const administrator = originalAdministrator;
          const hasAnotherTenant = administrator.user.memberships.some(
            (membership) => membership.tenantId !== id && membership.status === "ACTIVE",
          );
          if (hasAnotherTenant) {
            throw new ConflictException(
              "O administrador está vinculado a outra empresa. Use o fluxo explícito de convite ou vínculo.",
            );
          }

          const emailOwner = await tx.user.findUnique({
            where: { email: responsibleEmail },
            select: { id: true },
          });
          if (emailOwner && emailOwner.id !== administrator.userId) {
            throw new ConflictException("O e-mail informado já pertence a outro usuário.");
          }

          await updateAdministratorIdentity(
            tx,
            administrator.userId,
            administrator.id,
            responsibleName,
            responsibleEmail,
            passwordHash,
          );
          const updatedTenant = await tx.tenant.update({
            where: { id },
            data: {
              responsibleName,
              responsibleEmail,
              technicalEmail: responsibleEmail,
              ...(passwordHash ? { authRevokedAt: credentialsUpdatedAt } : {}),
            },
          });
          if (passwordHash) {
            await revokeAdministratorCredentials(tx, administrator.userId, credentialsUpdatedAt);
          }
          await tx.platformAuditLog.create({
            data: {
              actorUserId: current.userId,
              actorPlatformRole: current.platformRole,
              action: "tenant.administrator_credentials.updated",
              targetType: "tenant_administrator",
              targetId: administrator.userId,
              tenantId: id,
              impersonationSessionId: current.impersonationSessionId,
              metadataJson: {
                membershipId: administrator.id,
                nameChanged: tenant.responsibleName !== responsibleName,
                emailChanged: tenant.responsibleEmail !== responsibleEmail,
                passwordChanged: Boolean(passwordHash),
              },
            },
          });

          return {
            ok: true,
            responsibleName: updatedTenant.responsibleName,
            responsibleEmail: updatedTenant.responsibleEmail,
            credentialsUpdatedAt,
          };
        },
        { maxWait: 10_000, timeout: 30_000 },
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("O e-mail informado já pertence a outro usuário.");
      }
      throw error;
    }
  }

  async createTenant(dto: CreateTenantDto, current: AuthenticatedUser) {
    if (dto.admin) assertBcryptPasswordLength(dto.admin.password);
    const slug = normalizeSlug(dto.slug);
    const plan = await this.activePlanOrThrow(dto.planId);
    const administratorEmail = dto.admin?.email.toLowerCase().trim();
    const initialStatus = dto.initialStatus ?? "TRIAL";
    const settings = await this.settings();
    const passwordHash = dto.admin ? await hash(dto.admin.password, 12) : null;
    const created = await this.prisma.$transaction(async (tx) => {
      if (administratorEmail) {
        const existingAdministrator = await tx.user.findUnique({
          where: { email: administratorEmail },
          include: { memberships: { select: { id: true } } },
        });
        if (existingAdministrator && existingAdministrator.platformRole !== "USER") {
          throw new ConflictException(
            "O e-mail do administrador pertence a um acesso da plataforma e não pode ser reutilizado.",
          );
        }
        if (existingAdministrator?.memberships.length) {
          throw new ConflictException(
            "O e-mail do administrador já está vinculado a outra empresa.",
          );
        }
      }
      const tenant = await tx.tenant.create({
        data: {
          name: dto.name.trim(),
          legalName: dto.name.trim(),
          displayName: dto.name.trim(),
          slug,
          status: initialStatus,
          timezone: dto.timezone ?? "America/Sao_Paulo",
          locale: dto.locale ?? "pt-BR",
          technicalEmail: administratorEmail ?? dto.responsibleEmail?.toLowerCase().trim(),
          responsibleName: nullable(dto.responsibleName),
          responsibleEmail: normalizeNullableEmail(dto.responsibleEmail),
          responsiblePhone: nullable(dto.responsiblePhone),
          responsibleTitle: nullable(dto.responsibleTitle),
          notes: nullable(dto.notes),
          maxUsers: dto.maxUsers,
          maxConnections: dto.maxConnections,
          activatedAt: new Date(),
        },
      });
      const roles = await seedTenantRoles(tx, tenant.id);
      await initializeTenantOnboarding(tx, tenant.id);
      let membership: { id: string } | null = null;
      if (dto.admin && administratorEmail && passwordHash) {
        membership = await provisionLegacyAdministrator(
          tx,
          tenant.id,
          roles.tenant_admin.id,
          administratorEmail,
          dto.admin.name.trim(),
          passwordHash,
        );
      }
      const subscription = await tx.tenantSubscription.create({
        data: {
          tenantId: tenant.id,
          planId: plan.id,
          status: initialStatus === "ACTIVE" ? "ACTIVE" : "TRIALING",
          trialEndsAt:
            initialStatus === "TRIAL"
              ? addDays(new Date(), plan.trialDays || settings.defaultTrialDays)
              : null,
          currentPeriodEnd: addDays(new Date(), settings.defaultSubscriptionPeriodDays),
          limitsSnapshot: coerceLimits(plan.limits),
          featuresSnapshot: coerceFeatures(plan.features),
          ...(await this.contractFields(tx, plan)),
          revision: 1,
          createdByUserId: current.userId,
        },
      });
      await recordContractRevision(tx, subscription, current.userId, "subscription.created");
      await tx.subscriptionHistory.create({
        data: {
          subscriptionId: subscription.id,
          tenantId: tenant.id,
          nextPlanId: plan.id,
          nextStatus: subscription.status,
          reason: "tenant.created",
          actorUserId: current.userId,
        },
      });
      return { tenant, membership, subscription };
    });
    await this.audit.record({
      actor: current,
      action: "tenant.created",
      targetType: "tenant",
      targetId: created.tenant.id,
      tenantId: created.tenant.id,
      metadata: { slug, planId: plan.id, membershipId: created.membership?.id, initialStatus },
    });
    return this.tenantDetail(created.tenant.id);
  }

  async updateTenant(id: string, dto: UpdateTenantDto, current: AuthenticatedUser) {
    return this.tenantControlConfiguration.updateTenant(id, dto, current);
  }

  async tenantConfiguration(id: string) {
    return this.tenantControlConfiguration.tenantConfiguration(id);
  }

  async updateTenantConfiguration(
    id: string,
    dto: UpdateTenantConfigurationDto,
    current: AuthenticatedUser,
  ) {
    return this.tenantControlConfiguration.updateTenantConfiguration(id, dto, current);
  }

  async settings() {
    const setting = await this.prisma.platformSetting.findUnique({
      where: { key: PLATFORM_SETTINGS_KEY },
    });
    return normalizePlatformSettings(setting?.value);
  }

  async updateSettings(dto: UpdatePlatformSettingsDto, current: AuthenticatedUser) {
    const value = normalizePlatformSettings(dto);
    await this.prisma.platformSetting.upsert({
      where: { key: PLATFORM_SETTINGS_KEY },
      update: { value, updatedByUserId: current.userId },
      create: { key: PLATFORM_SETTINGS_KEY, value, updatedByUserId: current.userId },
    });
    await this.audit.record({
      actor: current,
      action: "platform.settings.updated",
      targetType: "platform_setting",
      targetId: PLATFORM_SETTINGS_KEY,
      metadata: value,
    });
    return value;
  }

  suspendTenant(id: string, dto: ReasonDto, current: AuthenticatedUser) {
    return this.transitionTenant(id, "SUSPENDED", dto.reason, current, "tenant.suspended");
  }

  reactivateTenant(id: string, dto: ReasonDto, current: AuthenticatedUser) {
    return this.transitionTenant(id, "ACTIVE", dto.reason, current, "tenant.reactivated");
  }

  async terminateTenant(id: string, dto: TerminateTenantDto, current: AuthenticatedUser) {
    const tenant = await this.requireTenant(id);
    if (dto.confirmSlug !== tenant.slug)
      throw new BadRequestException({ code: "TENANT_CONFIRMATION_INVALID" });
    return this.transitionTenant(id, "TERMINATED", dto.reason, current, "tenant.terminated");
  }

  async usage(id: string) {
    await this.requireTenant(id);
    const [usage, entitlements] = await Promise.all([
      this.entitlements.getUsage(id),
      this.entitlements.getEntitlements(id),
    ]);
    return { tenantId: id, usage, entitlements };
  }

  async listPlans(query: PlatformListQueryDto) {
    const { page, pageSize, skip } = platformPagination(query);
    const q = trimmedSearch(query);
    const status = optionalPlanStatus(query.status);
    const where: Prisma.PlanWhereInput = await foldedSearchWhere(
      this.prisma,
      "Plan",
      { globalCatalog: true },
      {
        ...(status ? { status } : {}),
        ...(q
          ? {
              OR: [
                { name: { contains: q, mode: "insensitive" } },
                { code: { contains: q, mode: "insensitive" } },
              ],
            }
          : {}),
      },
    );
    return this.prisma.plan
      .findMany({
        where,
        skip,
        take: pageSize,
        orderBy: { name: "asc" },
        include: { _count: { select: { subscriptions: true } } },
      })
      .then(async (items) =>
        paginated(
          items.map((plan) => serializePlan(plan)),
          await this.prisma.plan.count({ where }),
          page,
          pageSize,
        ),
      );
  }

  async planDetail(id: string) {
    const plan = await this.prisma.plan.findUnique({
      where: { id },
      include: {
        subscriptions: {
          take: 20,
          orderBy: { createdAt: "desc" },
          include: { tenant: { select: { id: true, slug: true, name: true, status: true } } },
        },
        _count: { select: { subscriptions: true } },
      },
    });
    if (!plan) throw new NotFoundException("Plano não encontrado.");
    return plan;
  }

  async createPlan(dto: CreatePlanDto, current: AuthenticatedUser) {
    const data = validatePlanConfig(dto.features, dto.limits);
    const baseCode = normalizePlatformSlug(dto.name).replace(/-/g, "_") || "plano";
    let code = baseCode;
    for (let suffix = 2; await this.prisma.plan.findUnique({ where: { code } }); suffix += 1) {
      code = `${baseCode.slice(0, 58)}_${suffix}`;
    }
    const plan = await this.prisma.$transaction(async (tx) => {
      const composition =
        dto.composition === undefined ? undefined : await prepareComposition(tx, dto.composition);
      const created = await tx.plan.create({
        data: {
          code,
          name: dto.name.trim(),
          description: nullable(dto.description),
          status: dto.status ?? "ACTIVE",
          billingPeriod: dto.billingPeriod ?? "MANUAL",
          priceCents: dto.priceCents,
          trialDays: dto.trialDays ?? 0,
          effectiveAt: dto.effectiveAt ? new Date(dto.effectiveAt) : undefined,
          composition,
          version: 1,
          features: data.features,
          limits: data.limits,
        },
      });
      await tx.planVersion.create({
        data: {
          planId: created.id,
          number: 1,
          snapshot: planSnapshot(created),
          actorUserId: current.userId,
        },
      });
      await tx.platformAuditLog.create({
        data: {
          actorUserId: current.userId,
          actorPlatformRole: current.platformRole,
          action: "plan.created",
          targetType: "plan",
          targetId: created.id,
          metadataJson: { code: created.code },
        },
      });
      return created;
    });
    return plan;
  }

  async updatePlan(id: string, dto: UpdatePlanDto, current: AuthenticatedUser) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw(Prisma.sql`SELECT id FROM "plans" WHERE id = ${id} FOR UPDATE`);
      const existing = await tx.plan.findUnique({ where: { id } });
      if (!existing) throw new NotFoundException("Plano não encontrado.");
      const composition =
        dto.composition === undefined ? undefined : await prepareComposition(tx, dto.composition);
      const plan = await tx.plan.update({
        where: { id },
        data: {
          name: dto.name?.trim(),
          description: nullable(dto.description),
          status: dto.status,
          trialDays: dto.trialDays,
          priceCents: dto.priceCents,
          billingPeriod: dto.billingPeriod,
          effectiveAt: dto.effectiveAt ? new Date(dto.effectiveAt) : undefined,
          composition,
          version: { increment: 1 },
          ...(dto.features || dto.limits
            ? validatePlanConfig(dto.features ?? existing.features, dto.limits ?? existing.limits)
            : {}),
        },
      });
      await tx.planVersion.create({
        data: {
          planId: id,
          number: plan.version,
          snapshot: planSnapshot(plan),
          actorUserId: current.userId,
        },
      });
      await tx.platformAuditLog.create({
        data: {
          actorUserId: current.userId,
          actorPlatformRole: current.platformRole,
          action: "plan.updated",
          targetType: "plan",
          targetId: id,
        },
      });
      return plan;
    });
  }

  async archivePlan(id: string, current: AuthenticatedUser) {
    const existing = await this.prisma.plan.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("Plano não encontrado.");
    if (existing.status === "ARCHIVED") throw new ConflictException("O plano já está arquivado.");
    const plan = await this.prisma.plan.update({
      where: { id },
      data: { status: "ARCHIVED", archivedAt: new Date() },
    });
    await this.audit.record({
      actor: current,
      action: "plan.archived",
      targetType: "plan",
      targetId: id,
    });
    return plan;
  }

  async unarchivePlan(id: string, current: AuthenticatedUser) {
    const existing = await this.prisma.plan.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("Plano não encontrado.");
    if (existing.status !== "ARCHIVED") throw new ConflictException("O plano não está arquivado.");
    const plan = await this.prisma.plan.update({
      where: { id },
      data: { status: "INACTIVE", archivedAt: null },
    });
    await this.audit.record({
      actor: current,
      action: "plan.unarchived",
      targetType: "plan",
      targetId: id,
    });
    return plan;
  }

  async deactivatePlan(id: string, current: AuthenticatedUser) {
    const existing = await this.prisma.plan.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("Plano não encontrado.");
    if (existing.status === "INACTIVE") throw new ConflictException("O plano já está inativo.");
    if (existing.status === "ARCHIVED") {
      throw new ConflictException("Desarquive o plano antes de alterar seu status.");
    }
    const plan = await this.prisma.plan.update({
      where: { id },
      data: { status: "INACTIVE" },
    });
    await this.audit.record({
      actor: current,
      action: "plan.deactivated",
      targetType: "plan",
      targetId: id,
    });
    return plan;
  }

  async activatePlan(id: string, current: AuthenticatedUser) {
    const existing = await this.prisma.plan.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("Plano não encontrado.");
    if (existing.status === "ACTIVE") throw new ConflictException("O plano já está ativo.");
    if (existing.status !== "INACTIVE") {
      throw new ConflictException("Somente planos inativos podem ser ativados por esta ação.");
    }
    const plan = await this.prisma.plan.update({
      where: { id },
      data: { status: "ACTIVE" },
    });
    await this.audit.record({
      actor: current,
      action: "plan.activated",
      targetType: "plan",
      targetId: id,
    });
    return plan;
  }

  async deletePlan(id: string, current: AuthenticatedUser) {
    const existing = await this.prisma.plan.findUnique({
      where: { id },
      include: { _count: { select: { subscriptions: true, versions: true } } },
    });
    if (!existing) throw new NotFoundException("Plano não encontrado.");
    if (existing._count.subscriptions > 0) {
      throw new ConflictException(
        "O plano possui assinaturas vinculadas e não pode ser excluído. Desative-o para impedir novas utilizações.",
      );
    }
    if (existing._count.versions > 0)
      throw new ConflictException(
        "O plano possui versões comerciais preservadas. Desative-o ou arquive-o para impedir novas utilizações.",
      );
    try {
      await this.prisma.plan.delete({ where: { id } });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003")
        throw new ConflictException(
          "O plano possui histórico comercial e não pode ser excluído. Desative-o ou arquive-o.",
        );
      throw error;
    }
    await this.audit.record({
      actor: current,
      action: "plan.deleted",
      targetType: "plan",
      targetId: id,
      metadata: { code: existing.code, previousStatus: existing.status },
    });
    return { id, deleted: true };
  }

  async createSubscription(
    tenantId: string,
    dto: CreateSubscriptionDto,
    current: AuthenticatedUser,
  ) {
    await this.requireTenant(tenantId);
    const plan = await this.activePlanOrThrow(dto.planId);
    const settings = await this.settings();
    const client = await this.prisma.customerCommercialProfile.findUnique({ where: { tenantId } });
    const subscription = await this.prisma.$transaction(async (tx) => {
      await assertLegacyControlAuthority(tx, tenantId);
      await tx.tenantSubscription.updateMany({
        where: { tenantId, status: { in: activeSubscriptionStatuses } },
        data: { status: "CANCELLED", cancelledAt: new Date() },
      });
      const created = await tx.tenantSubscription.create({
        data: {
          tenantId,
          planId: plan.id,
          clientId: client?.id,
          customerTenantId: client?.customerTenantId,
          customerId: client?.customerId,
          status: "ACTIVE",
          startsAt: dto.startsAt ? new Date(dto.startsAt) : new Date(),
          currentPeriodStart: dto.startsAt ? new Date(dto.startsAt) : new Date(),
          currentPeriodEnd: dto.currentPeriodEnd
            ? new Date(dto.currentPeriodEnd)
            : dto.indefinite
              ? new Date("9999-12-31T23:59:59.999Z")
              : addDays(new Date(), settings.defaultSubscriptionPeriodDays),
          indefinite: dto.indefinite ?? false,
          monthlyValueCents: dto.monthlyValueCents ?? plan.priceCents,
          discountCents: dto.discountCents ?? 0,
          couponCode: nullable(dto.couponCode),
          notes: nullable(dto.notes),
          limitsSnapshot: coerceLimits(plan.limits),
          featuresSnapshot: coerceFeatures(plan.features),
          ...(await this.contractFields(tx, plan)),
          revision: 1,
          createdByUserId: current.userId,
        },
      });
      await recordContractRevision(tx, created, current.userId, "subscription.created");
      await tx.subscriptionHistory.create({
        data: {
          subscriptionId: created.id,
          tenantId,
          nextPlanId: plan.id,
          nextStatus: created.status,
          reason: dto.reason ?? "subscription.created",
          actorUserId: current.userId,
        },
      });
      return created;
    });
    await this.audit.record({
      actor: current,
      action: "subscription.created",
      targetType: "subscription",
      targetId: subscription.id,
      tenantId,
    });
    return subscription;
  }

  async createCustomerSubscription(
    customerId: string,
    dto: CreateCustomerSubscriptionDto,
    current: AuthenticatedUser,
  ) {
    const createOptions = subscriptionCreateOptions(dto);
    const plan = await this.activePlanOrThrow(dto.planId);
    const settings = await this.settings();
    const fingerprint = createHash("sha256")
      .update(
        JSON.stringify({
          customerId,
          responsibleName: dto.responsibleName?.trim() ?? null,
          responsibleEmail: dto.responsibleEmail?.trim().toLowerCase() ?? null,
          ...createOptions,
          planId: dto.planId,
          startsAt: dto.startsAt ?? null,
          currentPeriodEnd: dto.currentPeriodEnd ?? null,
          indefinite: dto.indefinite ?? false,
          monthlyValueCents: dto.monthlyValueCents ?? plan.priceCents,
          discountCents: dto.discountCents ?? 0,
          couponCode: dto.couponCode ?? null,
          notes: dto.notes ?? null,
        }),
      )
      .digest("hex");
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${ROOT_TENANT_REGISTRY_KEY}))`;
      const owner = await this.unifiedClients.root(tx, current);
      const previous = await tx.tenantSubscription.findUnique({
        where: { creationRequestId: dto.requestId },
        include: { client: { include: { customer: { select: commercialCustomerSelection } } } },
      });
      if (previous) {
        if (
          previous.createdByUserId !== current.userId ||
          previous.customerTenantId !== owner ||
          previous.customerId !== customerId ||
          previous.creationRequestHash !== fingerprint
        )
          throw new ConflictException(
            "Esta solicitação já foi utilizada com outros dados. Atualize antes de continuar.",
          );
        return { ...previous, client: nullableCommercialCustomerView(previous.client) };
      }
      await tx.$queryRaw(
        Prisma.sql`SELECT id FROM customers WHERE id=${customerId} AND "tenantId"=${owner} FOR UPDATE`,
      );
      const customer = await tx.customer.findFirst({
        where: { id: customerId, tenantId: owner, archivedAt: null, status: { not: "CANCELLED" } },
        select: rootClientSelection,
      });
      if (!customer)
        throw new NotFoundException("Cliente não disponível no cadastro Geral da raiz.");
      let profile = await tx.customerCommercialProfile.findUnique({
        where: { customerTenantId_customerId: { customerTenantId: owner, customerId } },
      });
      if (profile?.status === "CANCELLED")
        throw new BadRequestException("A relação comercial deste cliente está cancelada.");
      if (!profile) {
        const created = await this.unifiedClients.registerInTransaction(
          tx,
          {
            customerId,
            responsibleName: dto.responsibleName?.trim() ?? customer.responsibleContactName ?? "",
            responsibleEmail: dto.responsibleEmail?.trim().toLowerCase() ?? customer.email ?? "",
            status: "ACTIVE",
          },
          current,
        );
        profile = await tx.customerCommercialProfile.findUniqueOrThrow({
          where: { id: created.id },
        });
      }
      const responsibleName = dto.responsibleName?.trim() ?? profile.responsibleName;
      const responsibleEmail =
        dto.responsibleEmail?.trim().toLowerCase() ?? profile.responsibleEmail;
      if (!responsibleName || !isValidRequiredEmail(responsibleEmail))
        throw new BadRequestException("Informe o contato responsável e um e-mail válido.");
      if (
        responsibleName !== profile.responsibleName ||
        responsibleEmail !== profile.responsibleEmail
      ) {
        if (!(current.platformPermissions ?? []).includes("platform.tenants.update"))
          throw new ForbiddenException(
            "Você não possui acesso para alterar os dados do responsável deste cliente.",
          );
        profile = await tx.customerCommercialProfile.update({
          where: { id: profile.id },
          data: { responsibleName, responsibleEmail },
        });
        await tx.platformAuditLog.create({
          data: {
            actorUserId: current.userId,
            actorPlatformRole: current.platformRole,
            action: "customer.commercial.responsible.updated",
            targetType: "client",
            targetId: profile.id,
            tenantId: owner,
            metadataJson: { customerId, source: "subscription.create" },
          },
        });
      }
      if (!profile.responsibleName.trim() || !isValidRequiredEmail(profile.responsibleEmail))
        throw new BadRequestException(
          "Revise o responsável administrativo e o e-mail para acesso.",
        );
      const startsAt = dto.startsAt ? new Date(dto.startsAt) : new Date();
      if (dto.currentPeriodEnd && new Date(dto.currentPeriodEnd) < startsAt)
        throw new BadRequestException("O fim do período não pode ser anterior ao início.");
      await assertSubscriptionTenantSlugAvailable(tx, createOptions.tenantSlug);
      const contract = await this.contractFields(tx, plan);
      const subscription = await tx.tenantSubscription.create({
        data: {
          tenantId: null,
          clientId: profile.id,
          customerTenantId: owner,
          customerId,
          planId: plan.id,
          status: "REGISTERING",
          startsAt,
          currentPeriodStart: startsAt,
          currentPeriodEnd: dto.currentPeriodEnd
            ? new Date(dto.currentPeriodEnd)
            : dto.indefinite
              ? new Date("9999-12-31T23:59:59.999Z")
              : addDays(startsAt, settings.defaultSubscriptionPeriodDays),
          indefinite: dto.indefinite ?? false,
          monthlyValueCents: dto.monthlyValueCents ?? plan.priceCents,
          discountCents: dto.discountCents ?? 0,
          couponCode: nullable(dto.couponCode),
          notes: nullable(dto.notes),
          limitsSnapshot: coerceLimits(plan.limits),
          featuresSnapshot: coerceFeatures(plan.features),
          ...contract,
          commercialSnapshot: subscriptionCommercialSnapshot(
            contract.commercialSnapshot,
            createOptions,
          ),
          revision: 1,
          createdByUserId: current.userId,
          creationRequestId: dto.requestId,
          creationRequestHash: fingerprint,
        },
        include: { client: { include: { customer: { select: commercialCustomerSelection } } } },
      });
      await recordContractRevision(tx, subscription, current.userId, "subscription.created");
      await tx.subscriptionHistory.create({
        data: {
          subscriptionId: subscription.id,
          tenantId: null,
          nextPlanId: plan.id,
          nextStatus: subscription.status,
          reason: dto.reason ?? "customer.subscription.created",
          actorUserId: current.userId,
        },
      });
      await tx.platformAuditLog.create({
        data: {
          actorUserId: current.userId,
          actorPlatformRole: current.platformRole,
          action: "customer.subscription.created",
          targetType: "subscription",
          targetId: subscription.id,
          tenantId: owner,
          metadataJson: { customerId, commercialProfileId: profile.id },
        },
      });
      return { ...subscription, client: nullableCommercialCustomerView(subscription.client) };
    });
  }

  async createClientSubscription(
    clientId: string,
    dto: CreateSubscriptionDto,
    current: AuthenticatedUser,
  ) {
    const plan = await this.activePlanOrThrow(dto.planId);
    const settings = await this.settings();
    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${ROOT_TENANT_REGISTRY_KEY}))`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${clientId}))`;
      await this.unifiedClients.assertLinked(tx, clientId);
      const client = await tx.customerCommercialProfile.findUnique({ where: { id: clientId } });
      if (!client) throw new NotFoundException("Cliente não encontrado.");
      if (client.status === "CANCELLED") {
        throw new BadRequestException("Não é possível assinar um cliente cancelado.");
      }
      const startsAt = dto.startsAt ? new Date(dto.startsAt) : new Date();
      const subscription = await tx.tenantSubscription.create({
        data: {
          tenantId: null,
          clientId: client.id,
          customerTenantId: client.customerTenantId,
          customerId: client.customerId,
          planId: plan.id,
          status: "REGISTERING",
          startsAt,
          currentPeriodStart: startsAt,
          currentPeriodEnd: dto.currentPeriodEnd
            ? new Date(dto.currentPeriodEnd)
            : dto.indefinite
              ? new Date("9999-12-31T23:59:59.999Z")
              : addDays(startsAt, settings.defaultSubscriptionPeriodDays),
          indefinite: dto.indefinite ?? false,
          monthlyValueCents: dto.monthlyValueCents ?? plan.priceCents,
          discountCents: dto.discountCents ?? 0,
          couponCode: nullable(dto.couponCode),
          notes: nullable(dto.notes),
          limitsSnapshot: coerceLimits(plan.limits),
          featuresSnapshot: coerceFeatures(plan.features),
          ...(await this.contractFields(tx, plan)),
          revision: 1,
          createdByUserId: current.userId,
        },
      });
      await recordContractRevision(tx, subscription, current.userId, "subscription.created");
      await tx.subscriptionHistory.create({
        data: {
          subscriptionId: subscription.id,
          tenantId: null,
          nextPlanId: plan.id,
          nextStatus: subscription.status,
          reason: dto.reason ?? "client.subscription.created",
          actorUserId: current.userId,
        },
      });
      return subscription;
    });
    await this.audit.record({
      actor: current,
      action: "client.subscription.created",
      targetType: "subscription",
      targetId: result.id,
      metadata: { clientId },
    });
    return this.subscriptionDetail(result.id);
  }

  async listSubscriptions(query: PlatformListQueryDto) {
    const { page, pageSize, skip } = platformPagination(query);
    const status = optionalSubscriptionStatus(query.status);
    const planId = optionalIdentifier(query.planId, "planId");
    const tenantId = optionalUuidLike(query.tenantId, "tenantId");
    const q = trimmedSearch(query);
    const city = query.city?.trim();
    const state = query.state?.trim().toUpperCase();
    const createdAt = dateRange(query.dateFrom, query.dateTo);
    const where: Prisma.TenantSubscriptionWhereInput = await foldedSearchWhere(
      this.prisma,
      "TenantSubscription",
      { globalCatalog: true },
      {
        ...(status ? { status } : {}),
        ...(planId ? { planId } : {}),
        ...(tenantId ? { tenantId } : {}),
        ...(createdAt ? { createdAt } : {}),
        ...(city || state
          ? {
              client: {
                customer: {
                  ...(city ? { city: { equals: city, mode: "insensitive" as const } } : {}),
                  ...(state ? { state } : {}),
                },
              },
            }
          : {}),
        ...(q
          ? {
              OR: [
                { client: { customer: { name: { contains: q, mode: "insensitive" } } } },
                { client: { responsibleName: { contains: q, mode: "insensitive" } } },
                { plan: { name: { contains: q, mode: "insensitive" } } },
              ],
            }
          : {}),
      },
    );
    return this.prisma.tenantSubscription
      .findMany({
        where,
        skip,
        take: pageSize,
        orderBy: { createdAt: "desc" },
        include: {
          tenant: { select: { id: true, name: true, slug: true, status: true } },
          plan: {
            select: {
              id: true,
              code: true,
              name: true,
              status: true,
              archivedAt: true,
              billingPeriod: true,
            },
          },
          client: { include: { customer: { select: commercialCustomerSelection } } },
          invoices: { orderBy: { createdAt: "desc" }, take: 1 },
          _count: { select: { invoices: { where: { status: { in: ["PAID", "RELEASED"] } } } } },
        },
      })
      .then(async (items) => {
        const [total, grouped] = await this.prisma.$transaction([
          this.prisma.tenantSubscription.count({ where }),
          this.prisma.tenantSubscription.groupBy({
            by: ["status"],
            where,
            orderBy: { status: "asc" },
            _count: { id: true },
          }),
        ]);
        const summaryRows = grouped as unknown as Array<{ status: string; _count: { id: number } }>;
        return {
          ...paginated(
            items.map((subscription) => ({
              ...serializeSubscription(subscription),
              financialActivationAllowed: subscription._count.invoices > 0,
            })),
            total,
            page,
            pageSize,
          ),
          summary: Object.fromEntries(summaryRows.map((item) => [item.status, item._count.id])),
        };
      });
  }

  async subscriptionDetail(id: string) {
    const subscription = await this.prisma.tenantSubscription.findUnique({
      where: { id },
      include: {
        tenant: true,
        plan: true,
        client: { include: { customer: { select: commercialCustomerSelection } } },
        history: { orderBy: { createdAt: "desc" }, take: 50 },
        revisions: { orderBy: { number: "desc" }, take: 50 },
        invoices: { orderBy: { createdAt: "desc" }, take: 20 },
      },
    });
    if (!subscription) throw new NotFoundException("Assinatura não encontrada.");
    return { ...subscription, client: nullableCommercialCustomerView(subscription.client) };
  }

  async updateSubscription(id: string, dto: UpdateSubscriptionDto, current: AuthenticatedUser) {
    const existing = await this.prisma.tenantSubscription.findUnique({
      where: { id },
      include: { plan: true },
    });
    if (!existing) throw new NotFoundException("Assinatura não encontrada.");
    const changingPlan = Boolean(dto.planId && dto.planId !== existing.planId);
    let nextPlan = existing.plan;
    if (changingPlan) {
      if (dto.confirmContractChange !== true || !dto.reason?.trim())
        throw new BadRequestException("Confirme a alteração contratual e informe o motivo.");
      nextPlan = await this.activePlanOrThrow(dto.planId!);
    }
    const limits = coerceLimits(changingPlan ? nextPlan.limits : existing.limitsSnapshot);
    const updated = await this.prisma.$transaction(async (tx) => {
      await assertLegacyControlAuthority(tx, existing.tenantId);
      await tx.$queryRaw(
        Prisma.sql`SELECT id FROM "tenant_subscriptions" WHERE id = ${id} FOR UPDATE`,
      );
      const locked = await tx.tenantSubscription.findUnique({ where: { id } });
      if (!locked || locked.updatedAt.getTime() !== existing.updatedAt.getTime())
        throw new ConflictException("A assinatura foi alterada. Atualize a tela.");
      if (changingPlan)
        await this.assertDowngradeAllowed(
          existing.tenantId,
          nextPlan.limits,
          nextPlan.composition,
          tx,
        );
      const subscription = await tx.tenantSubscription.update({
        where: { id },
        data: {
          planId: nextPlan.id,
          revision: { increment: 1 },
          ...(changingPlan ? await this.contractFields(tx, nextPlan) : {}),
          status: dto.status,
          ...(changingPlan
            ? { limitsSnapshot: limits, featuresSnapshot: coerceFeatures(nextPlan.features) }
            : {}),
          monthlyValueCents: dto.monthlyValueCents,
          discountCents: dto.discountCents,
          couponCode: nullable(dto.couponCode),
          notes: nullable(dto.notes),
        },
      });
      await recordContractRevision(
        tx,
        subscription,
        current.userId,
        dto.reason?.trim() || "subscription.changed",
      );
      if (existing.tenantId) {
        await tx.tenant.update({
          where: { id: existing.tenantId },
          data: {
            status: tenantStatusForSubscription(subscription.status),
            maxUsers: limits.maxUsers,
            maxConnections: limits.maxConnections,
          },
        });
      }
      await tx.subscriptionHistory.create({
        data: {
          subscriptionId: id,
          tenantId: existing.tenantId,
          previousPlanId: existing.planId,
          nextPlanId: subscription.planId,
          previousStatus: existing.status,
          nextStatus: subscription.status,
          reason: dto.reason ?? "subscription.changed",
          actorUserId: current.userId,
        },
      });
      return subscription;
    });
    await this.audit.record({
      actor: current,
      action: "subscription.changed",
      targetType: "subscription",
      targetId: id,
      tenantId: existing.tenantId,
    });
    return updated;
  }

  async deleteSubscription(id: string, current: AuthenticatedUser) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw(Prisma.sql`SELECT id FROM tenant_subscriptions WHERE id=${id} FOR UPDATE`);
      const subscription = await tx.tenantSubscription.findUnique({
        where: { id },
        include: {
          history: true,
          revisions: true,
          _count: { select: { invoices: true, financialEntries: true } },
        },
      });
      if (!subscription) throw new NotFoundException("Assinatura não encontrada.");
      if (
        subscription.tenantId ||
        subscription._count.invoices ||
        subscription._count.financialEntries
      )
        throw new ConflictException(
          "Não é possível excluir a assinatura enquanto houver tenant ou financeiro vinculado.",
        );
      await tx.platformAuditLog.create({
        data: {
          actorUserId: current.userId,
          actorPlatformRole: current.platformRole,
          action: "subscription.deleted",
          targetType: "subscription",
          targetId: id,
          metadataJson: JSON.parse(JSON.stringify(subscription)),
        },
      });
      await tx.subscriptionRevision.deleteMany({ where: { subscriptionId: id } });
      await tx.tenantSubscription.delete({ where: { id } });
      return { id, deleted: true };
    });
  }

  async cancelSubscription(id: string, dto: CancelSubscriptionDto, current: AuthenticatedUser) {
    const existing = await this.prisma.tenantSubscription.findUnique({
      where: { id },
      include: { tenant: true },
    });
    if (!existing) throw new NotFoundException("Assinatura não encontrada.");
    if (existing.status === "CANCELLED") {
      throw new ConflictException("A assinatura já está cancelada.");
    }
    if (
      ![
        "AWAITING_FINANCE",
        "FINANCE_RELEASED",
        "ACTIVE",
        "SUSPENDED",
        "REGISTERING",
        "TRIALING",
      ].includes(existing.status)
    ) {
      throw new ConflictException("A assinatura não pode ser cancelada no estado atual.");
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      await assertLegacyControlAuthority(tx, existing.tenantId);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${id}))`;
      const lockedSubscription = await tx.tenantSubscription.findUnique({ where: { id } });
      if (!lockedSubscription) throw new NotFoundException("Assinatura não encontrada.");
      if (lockedSubscription.status === "CANCELLED") {
        throw new ConflictException("A assinatura já está cancelada.");
      }
      if (
        ![
          "AWAITING_FINANCE",
          "FINANCE_RELEASED",
          "ACTIVE",
          "SUSPENDED",
          "REGISTERING",
          "TRIALING",
        ].includes(lockedSubscription.status)
      ) {
        throw new ConflictException("A assinatura não pode ser cancelada no estado atual.");
      }
      const cancelledAt = new Date();
      const reason = dto.reason?.trim() || "subscription.cancelled";
      if (lockedSubscription.tenantId) {
        const anotherActiveSubscription = await tx.tenantSubscription.findFirst({
          where: {
            tenantId: lockedSubscription.tenantId,
            id: { not: id },
            status: { not: "CANCELLED" },
          },
          select: { id: true },
        });
        if (anotherActiveSubscription) {
          throw new ConflictException(
            "A Tenant está vinculada a outra assinatura ativa e não pode ser excluída.",
          );
        }
      }
      const subscription = await tx.tenantSubscription.update({
        where: { id },
        data: {
          tenantId: null,
          status: "CANCELLED",
          cancelledAt,
          cancelAtPeriodEnd: false,
        },
      });
      await tx.subscriptionHistory.create({
        data: {
          subscriptionId: id,
          tenantId: lockedSubscription.tenantId,
          previousStatus: lockedSubscription.status,
          nextStatus: "CANCELLED",
          previousPlanId: lockedSubscription.planId,
          nextPlanId: lockedSubscription.planId,
          reason,
          actorUserId: current.userId,
        },
      });
      if (lockedSubscription.tenantId) {
        await this.deleteTenantDatabase(tx, lockedSubscription.tenantId);
      }
      return { subscription, deletedTenantId: lockedSubscription.tenantId };
    });
    await this.audit.record({
      actor: current,
      action: "subscription.cancelled",
      targetType: "subscription",
      targetId: id,
      metadata: updated.deletedTenantId ? { deletedTenantId: updated.deletedTenantId } : undefined,
    });
    return updated.subscription;
  }

  async generateSubscriptionFinance(id: string, current: AuthenticatedUser) {
    const existing = await this.prisma.tenantSubscription.findUnique({
      where: { id },
      include: {
        invoices: true,
        client: { include: { customer: { select: commercialCustomerSelection } } },
      },
    });
    if (!existing) throw new NotFoundException("Assinatura não encontrada.");
    if (existing.invoices.length) throw new ConflictException("Financeiro já gerado.");
    if (!["REGISTERING", "TRIALING"].includes(existing.status)) {
      throw new ConflictException("Financeiro não pode ser gerado no estado atual.");
    }
    const subtotalCents = existing.monthlyValueCents ?? 0;
    const invoice = await this.prisma.$transaction(async (tx) => {
      const created = await tx.invoice.create({
        data: {
          tenantId: existing.tenantId,
          subscriptionId: id,
          number: await this.nextInvoiceNumber(),
          status: "OPEN",
          currency: "BRL",
          subtotalCents,
          discountCents: existing.discountCents,
          totalCents: Math.max(0, subtotalCents - existing.discountCents),
          dueAt: addDays(new Date(), 7),
          referenceDate: new Date(),
          reference: new Date().toLocaleDateString("pt-BR", { month: "2-digit", year: "numeric" }),
          couponCode: existing.couponCode,
          notes: existing.notes,
        },
      });
      await tx.tenantSubscription.update({ where: { id }, data: { status: "AWAITING_FINANCE" } });
      await tx.subscriptionHistory.create({
        data: {
          subscriptionId: id,
          tenantId: existing.tenantId,
          previousPlanId: existing.planId,
          nextPlanId: existing.planId,
          previousStatus: existing.status,
          nextStatus: "AWAITING_FINANCE",
          reason: "subscription.finance.generated",
          actorUserId: current.userId,
        },
      });
      return created;
    });
    await this.audit.record({
      actor: current,
      action: "subscription.finance.generated",
      targetType: "subscription",
      targetId: id,
      tenantId: existing.tenantId ?? undefined,
      metadata: { invoiceId: invoice.id },
    });
    return this.subscriptionDetail(id);
  }

  async activateSubscription(id: string, current: AuthenticatedUser) {
    const existing = await this.prisma.tenantSubscription.findUnique({
      where: { id },
      include: {
        client: { include: { customer: { select: commercialCustomerSelection } } },
        plan: true,
        invoices: { orderBy: { createdAt: "desc" } },
      },
    });
    if (!existing) throw new NotFoundException("Assinatura não encontrada.");
    if (existing.status === "ACTIVE") throw new ConflictException("A assinatura já está ativa.");
    if (existing.status === "SUSPENDED") {
      if (!existing.tenantId) {
        throw new ConflictException("A assinatura suspensa não possui uma Tenant para reativar.");
      }
      const reactivatedAt = new Date();
      await this.prisma.$transaction(async (tx) => {
        await assertLegacyControlAuthority(tx, existing.tenantId);
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${ROOT_TENANT_REGISTRY_KEY}))`;
        if (!existing.client)
          throw new ConflictException(
            "Associe o cliente ao cadastro Geral da raiz antes de reativar.",
          );
        await this.unifiedClients.assertLinked(tx, existing.client.id);
        await tx.tenantSubscription.update({
          where: { id },
          data: { status: "ACTIVE", suspensionReason: null },
        });
        await tx.tenant.update({
          where: { id: existing.tenantId! },
          data: {
            status: "ACTIVE",
            suspendedAt: null,
            suspensionReason: null,
            authRevokedAt: reactivatedAt,
          },
        });
        await tx.subscriptionHistory.create({
          data: {
            subscriptionId: id,
            tenantId: existing.tenantId,
            previousPlanId: existing.planId,
            nextPlanId: existing.planId,
            previousStatus: "SUSPENDED",
            nextStatus: "ACTIVE",
            reason: "subscription.reactivated",
            actorUserId: current.userId,
          },
        });
      });
      await this.audit.record({
        actor: current,
        action: "subscription.reactivated",
        targetType: "subscription",
        targetId: id,
        tenantId: existing.tenantId,
      });
      return this.subscriptionDetail(id);
    }
    const recreatingCancelledSubscription = existing.status === "CANCELLED";
    if (!recreatingCancelledSubscription) {
      if (!existing.invoices.length) throw new ConflictException("Financeiro ainda não gerado.");
      const hasReleasedInvoice = existing.invoices.some((invoice) =>
        ["PAID", "RELEASED"].includes(invoice.status),
      );
      if (!hasReleasedInvoice) {
        throw new ConflictException("A ativação exige uma fatura paga ou liberada.");
      }
    }
    if (!existing.client)
      throw new BadRequestException("A assinatura não possui cliente vinculado.");
    if (existing.tenantId && !recreatingCancelledSubscription)
      throw new ConflictException("A assinatura já possui uma tenant vinculada.");
    const invitationEmailEnabled = this.tenantAdministratorInvitationEmailEnabled();
    if (invitationEmailEnabled) this.email?.assertInvitationDeliveryReady();
    const invitationToken = randomBytes(32).toString("base64url");
    const invitationExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60_000);
    const temporaryPasswordHash = invitationEmailEnabled
      ? null
      : await hash(DEFAULT_TENANT_ADMIN_PASSWORD, 12);
    let tenant: {
      id: string;
      administratorProvisioning: "invitation_email" | "temporary_password" | "existing_user_linked";
      passwordChangeRequired: boolean;
    };
    try {
      tenant = await this.prisma.$transaction(async (tx) => {
        await assertLegacyControlAuthority(tx, existing.tenantId);
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${ROOT_TENANT_REGISTRY_KEY}))`;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${id}))`;
        const lockedSubscription = await tx.tenantSubscription.findUnique({
          where: { id },
          include: {
            client: { include: { customer: { select: commercialCustomerSelection } } },
            plan: true,
            invoices: { orderBy: { createdAt: "desc" } },
          },
        });
        if (!lockedSubscription) throw new NotFoundException("Assinatura não encontrada.");
        const recreatingCancelled = lockedSubscription.status === "CANCELLED";
        if (lockedSubscription.tenantId && !recreatingCancelled) {
          throw new ConflictException("A assinatura já possui uma tenant vinculada.");
        }
        if (
          !recreatingCancelled &&
          !lockedSubscription.invoices.some((invoice) =>
            ["PAID", "RELEASED"].includes(invoice.status),
          )
        ) {
          throw new ConflictException("A ativação exige uma fatura paga ou liberada.");
        }
        const refreshedClient = lockedSubscription.client;
        if (!refreshedClient) {
          throw new BadRequestException("A assinatura não possui cliente vinculado.");
        }
        const canonicalLink = await this.unifiedClients.assertLinked(tx, refreshedClient.id);
        if (!canonicalLink.customer.city || !canonicalLink.customer.state)
          throw new ConflictException(
            "Complete a cidade e a UF do cliente no cadastro Geral antes de liberar a tenant.",
          );
        if (refreshedClient.status === "CANCELLED") {
          throw new ConflictException(
            "Não é possível ativar a assinatura de um cliente cancelado.",
          );
        }
        if (recreatingCancelled && lockedSubscription.tenantId) {
          const anotherActiveSubscription = await tx.tenantSubscription.findFirst({
            where: {
              tenantId: lockedSubscription.tenantId,
              id: { not: id },
              status: { not: "CANCELLED" },
            },
            select: { id: true },
          });
          if (anotherActiveSubscription) {
            throw new ConflictException(
              "A Tenant está vinculada a outra assinatura ativa e não pode ser recriada.",
            );
          }
          await tx.tenantSubscription.update({
            where: { id },
            data: { tenantId: null },
          });
          await this.deleteTenantDatabase(tx, lockedSubscription.tenantId);
        }
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${refreshedClient.id}))`;
        const limits = coerceLimits(lockedSubscription.limitsSnapshot);
        const baseSlug =
          normalizePlatformSlug(refreshedClient.customer.name) ||
          `cliente-${refreshedClient.id.slice(0, 8)}`;
        const requestedSlug = requestedSubscriptionTenantSlug(
          lockedSubscription.commercialSnapshot,
        );
        let slug =
          requestedSlug ??
          (baseSlug.length >= 3 ? baseSlug : `${baseSlug}-${refreshedClient.id.slice(0, 6)}`);
        for (let suffix = 2; await tx.tenant.findUnique({ where: { slug } }); suffix += 1) {
          if (requestedSlug)
            throw new ConflictException(
              "O identificador da base já está em uso. Revise a assinatura antes de ativar.",
            );
          slug = `${baseSlug.slice(0, 56)}-${suffix}`;
        }
        const created = await tx.tenant.create({
          data: {
            name: refreshedClient.customer.name,
            legalName: refreshedClient.customer.name,
            displayName: refreshedClient.customer.name,
            slug,
            status: "ACTIVE",
            document: refreshedClient.customer.document,
            billingEmail: refreshedClient.responsibleEmail,
            technicalEmail: refreshedClient.responsibleEmail,
            responsibleName: refreshedClient.responsibleName,
            responsibleEmail: refreshedClient.responsibleEmail,
            maxUsers: limits.maxUsers,
            maxConnections: limits.maxConnections,
            activatedAt: new Date(),
          },
        });
        const roles = await seedTenantRoles(tx, created.id);
        await initializeTenantOnboarding(tx, created.id);
        const { administratorProvisioning, passwordChangeRequired } =
          await provisionSubscriptionAdministrator(tx, {
            tenantId: created.id,
            roleId: roles.tenant_admin.id,
            clientId: refreshedClient.id,
            responsibleEmail: refreshedClient.responsibleEmail,
            responsibleName: refreshedClient.responsibleName,
            recreatingCancelled,
            invitationEmailEnabled,
            invitationToken,
            invitationExpiresAt,
            temporaryPasswordHash,
          });
        await tx.tenantSubscription.update({
          where: { id },
          data: {
            tenantId: created.id,
            status: "ACTIVE",
            ...(recreatingCancelled
              ? {
                  cancelledAt: null,
                  cancelAtPeriodEnd: false,
                  suspensionReason: null,
                }
              : {}),
          },
        });
        await tx.invoice.updateMany({
          where: { subscriptionId: id },
          data: { tenantId: created.id },
        });
        await tx.subscriptionHistory.create({
          data: {
            subscriptionId: id,
            tenantId: created.id,
            previousPlanId: lockedSubscription.planId,
            nextPlanId: lockedSubscription.planId,
            previousStatus: lockedSubscription.status,
            nextStatus: "ACTIVE",
            reason: recreatingCancelled
              ? "subscription.reactivated_from_cancellation"
              : "subscription.activated",
            actorUserId: current.userId,
          },
        });
        if (administratorProvisioning === "invitation_email") {
          await this.email?.sendTenantAdministratorInvitation({
            to: refreshedClient.responsibleEmail,
            administratorName: refreshedClient.responsibleName,
            tenantName: created.name,
            acceptUrl: `${this.tenantAppUrl()}/login?invite=${encodeURIComponent(invitationToken)}`,
            expiresAt: invitationExpiresAt,
          });
        }
        return { ...created, administratorProvisioning, passwordChangeRequired };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException(
          "O e-mail do administrador já pertence a outro usuário. Informe um e-mail exclusivo.",
        );
      }
      throw error;
    }
    await this.audit.record({
      actor: current,
      action: recreatingCancelledSubscription
        ? "subscription.reactivated"
        : "subscription.activated",
      targetType: "subscription",
      targetId: id,
      tenantId: tenant.id,
      metadata: {
        administratorProvisioning: tenant.administratorProvisioning,
        passwordChangeRequired: tenant.passwordChangeRequired,
        ...(recreatingCancelledSubscription ? { recreatedFromCancellation: true } : {}),
      },
    });
    return this.subscriptionDetail(id);
  }

  async suspendSubscription(id: string, dto: ReasonDto, current: AuthenticatedUser) {
    const existing = await this.prisma.tenantSubscription.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("Assinatura não encontrada.");
    if (existing.status !== "ACTIVE" || !existing.tenantId) {
      throw new ConflictException("Somente assinaturas ativas podem ser suspensas.");
    }
    await this.prisma.$transaction(async (tx) => {
      await assertLegacyControlAuthority(tx, existing.tenantId);
      await Promise.all([
        tx.tenantSubscription.update({
          where: { id },
          data: { status: "SUSPENDED", suspensionReason: dto.reason.trim() },
        }),
        tx.tenant.update({
          where: { id: existing.tenantId! },
          data: {
            status: "SUSPENDED",
            suspendedAt: new Date(),
            suspensionReason: dto.reason.trim(),
            authRevokedAt: new Date(),
          },
        }),
        tx.subscriptionHistory.create({
          data: {
            subscriptionId: id,
            tenantId: existing.tenantId,
            previousPlanId: existing.planId,
            nextPlanId: existing.planId,
            previousStatus: "ACTIVE",
            nextStatus: "SUSPENDED",
            reason: dto.reason.trim(),
            actorUserId: current.userId,
          },
        }),
      ]);
    });
    await this.audit.record({
      actor: current,
      action: "subscription.suspended",
      targetType: "subscription",
      targetId: id,
      tenantId: existing.tenantId,
    });
    return this.subscriptionDetail(id);
  }

  history(id: string) {
    return this.prisma.subscriptionHistory.findMany({
      where: { subscriptionId: id },
      orderBy: { createdAt: "desc" },
    });
  }

  async listInvoices(query: PlatformListQueryDto) {
    await this.prisma.invoice.updateMany({
      where: { status: "OPEN", dueAt: { lt: new Date() } },
      data: { status: "OVERDUE" },
    });
    const { page, pageSize, skip } = platformPagination(query);
    const tenantId = optionalUuidLike(query.tenantId, "tenantId");
    const status = ["DRAFT", "OPEN", "PAID", "VOID", "OVERDUE", "RELEASED"].includes(
      query.status ?? "",
    )
      ? (query.status as "DRAFT" | "OPEN" | "PAID" | "VOID" | "OVERDUE" | "RELEASED")
      : undefined;
    const q = trimmedSearch(query);
    const planId = optionalIdentifier(query.planId, "planId");
    const dueAt = dateRange(query.dateFrom, query.dateTo);
    const where: Prisma.InvoiceWhereInput = await foldedSearchWhere(
      this.prisma,
      "Invoice",
      { globalCatalog: true },
      {
        ...(tenantId ? { tenantId } : {}),
        ...(status ? { status } : {}),
        ...(planId ? { subscription: { planId } } : {}),
        ...(dueAt ? { dueAt } : {}),
        ...(q
          ? {
              OR: [
                { number: { contains: q, mode: "insensitive" } },
                { reference: { contains: q, mode: "insensitive" } },
                {
                  subscription: {
                    client: { customer: { name: { contains: q, mode: "insensitive" } } },
                  },
                },
              ],
            }
          : {}),
      },
    );
    const items = await this.prisma.invoice.findMany({
      where,
      skip,
      take: pageSize,
      orderBy: { createdAt: "desc" },
      include: {
        tenant: {
          select: {
            id: true,
            name: true,
            slug: true,
            customerCommercialProfile: {
              include: { customer: { select: commercialCustomerSelection } },
            },
          },
        },
        subscription: {
          include: {
            plan: { select: { id: true, code: true, name: true, status: true } },
            client: { include: { customer: { select: commercialCustomerSelection } } },
          },
        },
      },
    });
    const [total, grouped] = await this.prisma.$transaction([
      this.prisma.invoice.count({ where }),
      this.prisma.invoice.groupBy({
        by: ["status"],
        where,
        orderBy: { status: "asc" },
        _count: { id: true },
        _sum: { totalCents: true },
      }),
    ]);
    const summaryRows = grouped as unknown as Array<{
      status: string;
      _count: { id: number };
      _sum: { totalCents: number | null };
    }>;
    return {
      ...paginated(
        items.map((invoice) => serializeInvoice(invoice)),
        total,
        page,
        pageSize,
      ),
      summary: {
        total: {
          count: summaryRows.reduce((sum, item) => sum + item._count.id, 0),
          cents: summaryRows.reduce((sum, item) => sum + (item._sum.totalCents ?? 0), 0),
        },
        byStatus: Object.fromEntries(
          summaryRows.map((item) => [
            item.status,
            { count: item._count.id, cents: item._sum.totalCents ?? 0 },
          ]),
        ),
      },
    };
  }

  private async platformActorNames(userIds: Array<string | null>) {
    const { tenantId } = await resolveRootTenantRegistry(this.config, this.prisma);
    if (!tenantId) return new Map<string, string | null>();
    const actors = await this.prisma.tenantMembership.findMany({
      where: {
        tenantId,
        userId: { in: [...new Set(userIds.filter((id): id is string => Boolean(id)))] },
      },
      select: { userId: true, presentationName: true },
    });
    return new Map(actors.map((actor) => [actor.userId, actor.presentationName]));
  }

  async invoiceDetail(id: string) {
    const invoice = await this.prisma.invoice.findUnique({
      where: { id },
      include: { tenant: true, subscription: { include: { plan: true } } },
    });
    if (!invoice) throw new NotFoundException("Fatura não encontrada.");
    // Only expose audit events for the invoice already authorized by this route.
    // No snapshot, metadata, email or unrelated user information is returned.
    const [audit, financialHistory] = await Promise.all([
      this.prisma.platformAuditLog.findMany({
        where: {
          targetType: "invoice",
          targetId: id,
          action: { in: ["invoice.created", "invoice.updated", "invoice.status.changed"] },
        },
        select: { id: true, action: true, createdAt: true, actorUserId: true },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      }),
      this.prisma.invoiceFinancialHistory.findMany({
        where: { invoiceId: id },
        select: { id: true, action: true, createdAt: true, actorUserId: true },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      }),
    ]);
    const names = await this.platformActorNames([
      ...audit.map((event) => event.actorUserId),
      ...financialHistory.map((event) => event.actorUserId),
    ]);
    const history = [
      ...audit.map((event) => ({
        id: event.id,
        action:
          event.action === "invoice.created"
            ? "CREATED"
            : event.action === "invoice.updated"
              ? "UPDATED"
              : "STATUS_CHANGED",
        createdAt: event.createdAt,
        actorName: event.actorUserId ? (names.get(event.actorUserId) ?? null) : null,
      })),
      ...financialHistory.map((event) => ({
        id: event.id,
        action: event.action,
        createdAt: event.createdAt,
        actorName: names.get(event.actorUserId) ?? null,
      })),
    ].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id));
    const created = history.find((event) => event.action === "CREATED");
    const updated = history
      .filter((event) => event.action === "UPDATED" || event.action === "STATUS_CHANGED")
      .at(-1);
    return {
      ...invoice,
      history,
      audit: {
        createdAt: invoice.createdAt,
        updatedAt: invoice.updatedAt,
        createdBy: created?.actorName ?? null,
        updatedBy: updated?.actorName ?? null,
      },
    };
  }

  async createInvoice(dto: CreateInvoiceDto, current: AuthenticatedUser) {
    const subscription = await this.prisma.tenantSubscription.findFirst({
      where: { id: dto.subscriptionId, ...(dto.tenantId ? { tenantId: dto.tenantId } : {}) },
    });
    if (!subscription) throw new BadRequestException("Assinatura inválida.");
    const settings = await this.settings();
    const totalCents = Math.max(0, dto.subtotalCents - (dto.discountCents ?? 0));
    const paidCents = dto.paidCents ?? 0;
    const released = dto.released ?? false;
    const status = invoiceStatusForValues(totalCents, paidCents, released, new Date(dto.dueAt));
    const invoice = await this.prisma.$transaction(async (tx) => {
      const created = await tx.invoice.create({
        data: {
          tenantId: subscription.tenantId,
          subscriptionId: dto.subscriptionId,
          number: await this.nextInvoiceNumber(),
          currency: dto.currency ?? settings.defaultCurrency,
          subtotalCents: dto.subtotalCents,
          discountCents: dto.discountCents ?? 0,
          totalCents,
          paidCents,
          released,
          releasedAt: released ? new Date() : null,
          paidAt: paidCents >= totalCents ? new Date() : null,
          status,
          dueAt: new Date(dto.dueAt),
          referenceDate: dto.referenceDate ? new Date(dto.referenceDate) : null,
          reference: nullable(dto.reference),
          couponCode: nullable(dto.couponCode),
          notes: nullable(dto.notes),
        },
      });
      await tx.tenantSubscription.update({
        where: { id: subscription.id },
        data: { status: status === "RELEASED" ? "FINANCE_RELEASED" : "AWAITING_FINANCE" },
      });
      return created;
    });
    await this.audit.record({
      actor: current,
      action: "invoice.created",
      targetType: "invoice",
      targetId: invoice.id,
      tenantId: invoice.tenantId ?? undefined,
    });
    return invoice;
  }

  async updateInvoiceStatus(id: string, dto: InvoiceStatusDto, current: AuthenticatedUser) {
    const existing = await this.prisma.invoice.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("Fatura não encontrada.");
    const invoice = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.invoice.update({
        where: { id },
        data: {
          status: dto.status,
          paidCents: dto.status === "PAID" ? existing.totalCents : undefined,
          paidAt: dto.status === "PAID" ? new Date() : undefined,
          released: dto.status === "RELEASED",
          releasedAt:
            dto.status === "RELEASED" ? new Date() : dto.status === "PAID" ? null : undefined,
          cancelledAt: dto.status === "VOID" ? new Date() : undefined,
        },
      });
      if (dto.status === "RELEASED") {
        await tx.tenantSubscription.update({
          where: { id: existing.subscriptionId },
          data: { status: "FINANCE_RELEASED" },
        });
      }
      return updated;
    });
    await this.audit.record({
      actor: current,
      action: "invoice.status.changed",
      targetType: "invoice",
      targetId: id,
      tenantId: invoice.tenantId ?? undefined,
      metadata: { status: dto.status },
    });
    return invoice;
  }

  async updateInvoice(id: string, dto: UpdateInvoiceDto, current: AuthenticatedUser) {
    const existing = await this.prisma.invoice.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("Fatura não encontrada.");
    if (existing.status === "VOID") {
      throw new ConflictException("Fatura finalizada não pode ser alterada.");
    }
    const subtotalCents = dto.subtotalCents ?? existing.subtotalCents;
    const discountCents = dto.discountCents ?? existing.discountCents;
    const totalCents = Math.max(0, subtotalCents - discountCents);
    const paidCents = dto.paidCents ?? existing.paidCents;
    const released = dto.released ?? existing.released;
    const dueAt = dto.dueAt ? new Date(dto.dueAt) : existing.dueAt;
    const status = invoiceStatusForValues(totalCents, paidCents, released, dueAt);
    const invoice = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.invoice.update({
        where: { id },
        data: {
          subtotalCents,
          discountCents,
          totalCents,
          paidCents,
          released,
          releasedAt: released ? (existing.releasedAt ?? new Date()) : null,
          paidAt: paidCents >= totalCents ? (existing.paidAt ?? new Date()) : null,
          status,
          dueAt,
          referenceDate: dto.referenceDate ? new Date(dto.referenceDate) : undefined,
          reference: nullable(dto.reference),
          couponCode: nullable(dto.couponCode),
          notes: nullable(dto.notes),
        },
      });
      await tx.tenantSubscription.update({
        where: { id: existing.subscriptionId },
        data: { status: status === "RELEASED" ? "FINANCE_RELEASED" : "AWAITING_FINANCE" },
      });
      return updated;
    });
    await this.audit.record({
      actor: current,
      action: "invoice.updated",
      targetType: "invoice",
      targetId: id,
      tenantId: invoice.tenantId ?? undefined,
    });
    return invoice;
  }

  async deleteInvoice(id: string, current: AuthenticatedUser) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw(Prisma.sql`SELECT id FROM invoices WHERE id=${id} FOR UPDATE`);
      const existing = await tx.invoice.findUnique({ where: { id } });
      if (!existing) throw new NotFoundException("Fatura não encontrada.");
      if (
        existing.released ||
        existing.releasedAt ||
        existing.paidAt ||
        existing.paidCents > 0 ||
        existing.status === "PAID"
      )
        throw new ConflictException("Não é permitido excluir um financeiro baixado ou liberado.");
      await tx.platformAuditLog.create({
        data: {
          actorUserId: current.userId,
          actorPlatformRole: current.platformRole,
          action: "invoice.deleted",
          targetType: "invoice",
          targetId: id,
          tenantId: existing.tenantId,
          metadataJson: JSON.parse(JSON.stringify(existing)),
        },
      });
      await tx.invoice.delete({ where: { id } });
      const remaining = await tx.invoice.count({
        where: { subscriptionId: existing.subscriptionId },
      });
      if (!remaining)
        await tx.tenantSubscription.update({
          where: { id: existing.subscriptionId },
          data: { status: "REGISTERING" },
        });
      return { id, deleted: true };
    });
  }

  async listAudit(query: PlatformListQueryDto) {
    const { page, pageSize, skip } = platformPagination(query);
    const q = trimmedSearch(query);
    const tenantId = optionalUuidLike(query.tenantId, "tenantId");
    const where: Prisma.PlatformAuditLogWhereInput = await foldedSearchWhere(
      this.prisma,
      "PlatformAuditLog",
      { globalCatalog: true },
      {
        ...(tenantId ? { tenantId } : {}),
        ...(q
          ? {
              OR: [
                { action: { contains: q, mode: "insensitive" } },
                { targetType: { contains: q, mode: "insensitive" } },
              ],
            }
          : {}),
      },
    );
    return this.prisma.platformAuditLog
      .findMany({
        where,
        skip,
        take: pageSize,
        orderBy: { createdAt: "desc" },
        include: {
          actor: { select: { id: true, email: true } },
          tenant: { select: { id: true, slug: true, name: true } },
        },
      })
      .then(async (items) => {
        const names = await this.platformActorNames(items.map((item) => item.actorUserId));
        return paginated(
          items.map((item) => ({
            ...item,
            actor: item.actor ? { ...item.actor, name: names.get(item.actor.id) ?? null } : null,
          })),
          await this.prisma.platformAuditLog.count({ where }),
          page,
          pageSize,
        );
      });
  }

  async auditDetail(id: string) {
    const log = await this.prisma.platformAuditLog.findUnique({
      where: { id },
      include: {
        actor: { select: { id: true, email: true } },
        tenant: { select: { id: true, slug: true, name: true } },
      },
    });
    if (!log) throw new NotFoundException("Evento de auditoria não encontrado.");
    const names = await this.platformActorNames([log.actorUserId]);
    return {
      ...log,
      actor: log.actor ? { ...log.actor, name: names.get(log.actor.id) ?? null } : null,
    };
  }

  async startImpersonation(dto: StartImpersonationDto, current: AuthenticatedUser) {
    const { session, membership } = await this.createImpersonation(dto, current);
    const tokens = await this.auth.issueImpersonationTokens({
      actorPlatformUserId: current.userId,
      impersonationSessionId: session.id,
      membershipId: dto.membershipId,
    });
    return { ...session, tenant: membership.tenant, membership, tokens };
  }

  async startImpersonationHandoff(dto: StartImpersonationHandoffDto, current: AuthenticatedUser) {
    const code = randomBytes(32).toString("base64url");
    const handoffExpiresAt = new Date(Date.now() + 60_000);
    const { session, membership } = await this.createImpersonation(dto, current, {
      handoffCodeHash: hashPlatformToken(code),
      handoffChallenge: dto.codeChallenge,
      handoffExpiresAt,
    });
    return {
      code,
      expiresAt: handoffExpiresAt,
      impersonationExpiresAt: session.expiresAt,
      tenant: membership.tenant,
    };
  }

  async exchangeImpersonationHandoff(dto: ExchangeImpersonationHandoffDto) {
    const now = new Date();
    const codeHash = hashPlatformToken(dto.code);
    this.assertHandoffRateLimit(codeHash, now.getTime());
    const session = await this.prisma.impersonationSession.findUnique({
      where: { handoffCodeHash: codeHash },
      include: {
        actor: { select: { id: true, email: true } },
        tenant: { select: { id: true, slug: true, name: true } },
      },
    });
    const challenge = pkceChallenge(dto.codeVerifier);
    if (
      !session ||
      !session.handoffChallenge ||
      !safeTokenEquals(session.handoffChallenge, challenge) ||
      !session.handoffExpiresAt ||
      session.handoffExpiresAt <= now ||
      session.expiresAt <= now ||
      session.handoffConsumedAt ||
      session.status !== "ACTIVE"
    ) {
      this.recordFailedHandoff(codeHash, now.getTime());
      throw new BadRequestException({
        code: "IMPERSONATION_HANDOFF_INVALID",
        message: "Acesso temporário inválido ou expirado.",
      });
    }
    const consumed = await consumeImpersonationHandoff(this.prisma, session.id, now);
    if (consumed.count !== 1) {
      this.recordFailedHandoff(codeHash, now.getTime());
      throw new BadRequestException({
        code: "IMPERSONATION_HANDOFF_INVALID",
        message: "Acesso temporário inválido ou expirado.",
      });
    }
    this.failedHandoffAttempts.delete(codeHash);
    const actorNames = await this.platformActorNames([session.actorUserId]);
    const tokens = await this.auth.issueImpersonationTokens({
      actorPlatformUserId: session.actorUserId,
      impersonationSessionId: session.id,
      membershipId: session.impersonatedMembershipId,
    });
    return {
      ...tokens,
      impersonation: {
        id: session.id,
        expiresAt: session.expiresAt,
        actorUser: { ...session.actor, name: actorNames.get(session.actorUserId) ?? null },
        tenant: session.tenant,
      },
    };
  }

  async stopCurrentImpersonation(current: AuthenticatedUser) {
    if (!current.impersonationSessionId || !current.actorPlatformUserId) {
      throw new BadRequestException({
        code: "IMPERSONATION_SESSION_REQUIRED",
        message: "Nenhuma impersonação ativa foi encontrada.",
      });
    }
    const stoppedAt = new Date();
    const stopped = await stopCurrentImpersonationSession(
      this.prisma,
      current.impersonationSessionId,
      current.actorPlatformUserId,
      stoppedAt,
    );
    if (stopped.count !== 1) {
      throw new BadRequestException({
        code: "IMPERSONATION_SESSION_INACTIVE",
        message: "A impersonação já foi encerrada ou expirou.",
      });
    }
    const actor = await this.prisma.user.findUnique({
      where: { id: current.actorPlatformUserId },
      select: { platformRole: true },
    });
    await this.prisma.platformAuditLog.create({
      data: {
        actorUserId: current.actorPlatformUserId,
        actorPlatformRole: actor?.platformRole ?? "SUPPORT",
        action: "impersonation.stopped",
        targetType: "impersonation",
        targetId: current.impersonationSessionId,
        tenantId: current.tenantId,
        impersonationSessionId: current.impersonationSessionId,
        metadataJson: { source: "tenant_handoff" },
      },
    });
    return { id: current.impersonationSessionId, stoppedAt };
  }

  private async createImpersonation(
    dto: StartImpersonationDto,
    current: AuthenticatedUser,
    handoff?: {
      handoffCodeHash: string;
      handoffChallenge: string;
      handoffExpiresAt: Date;
    },
  ) {
    const membership = await this.prisma.tenantMembership.findFirst({
      where: {
        id: dto.membershipId,
        tenantId: dto.tenantId,
        status: "ACTIVE",
        user: { status: "ACTIVE" },
      },
      include: { tenant: true },
    });
    if (!membership) throw new BadRequestException("Membership invalida para impersonação.");
    const ttl = readPositiveInteger(this.config, "TRIXUS_IMPERSONATION_TTL_MINUTES", 15);
    const session = await this.prisma.$transaction(async (tx) => {
      return createImpersonationSession(
        tx,
        current.userId,
        dto.tenantId,
        dto.membershipId,
        dto.reason.trim(),
        ttl,
        handoff,
      );
    });
    await this.audit.record({
      actor: current,
      action: "impersonation.started",
      targetType: "impersonation",
      targetId: session.id,
      tenantId: dto.tenantId,
      impersonationSessionId: session.id,
      metadata: { reason: dto.reason },
    });
    return { session, membership };
  }

  async stopImpersonation(id: string, current: AuthenticatedUser) {
    const existing = await this.prisma.impersonationSession.findFirst({
      where: { id, actorUserId: current.userId },
    });
    if (!existing) throw new NotFoundException("Sessão de impersonação não encontrada.");
    const session = await stopImpersonationSession(this.prisma, existing.id);
    await this.audit.record({
      actor: current,
      action: "impersonation.stopped",
      targetType: "impersonation",
      targetId: id,
      tenantId: session.tenantId,
      impersonationSessionId: id,
    });
    return session;
  }

  currentImpersonation(current: AuthenticatedUser) {
    return this.prisma.impersonationSession.findFirst({
      where: { actorUserId: current.userId, status: "ACTIVE", expiresAt: { gt: new Date() } },
      orderBy: { createdAt: "desc" },
      include: { tenant: true },
    });
  }

  async health() {
    const database = await this.prisma.$queryRaw`SELECT 1`
      .then(() => "up" as const)
      .catch(() => "down" as const);
    const outbound = await this.outboundQueue
      .health()
      .then((result) => ({ status: result.ok ? "up" : "down", configured: result.configured }))
      .catch(() => ({ status: "down", configured: true }));
    const campaign = await this.campaignQueue
      .health()
      .then((result) => ({ status: result.ok ? "up" : "down", configured: result.configured }))
      .catch(() => ({ status: "down", configured: true }));
    const realtime = await this.realtime.health();
    const evolution = evolutionConfigFromEnv();
    return {
      ok: database === "up",
      database,
      redis: outbound.status,
      outboundQueue: outbound,
      campaignQueue: campaign,
      workers: {
        outbound:
          this.config.get<string>("TRIXUS_QUEUE_WORKER_ENABLED") === "true"
            ? "configured"
            : "disabled",
        campaign: this.campaignQueue.enabled() ? "configured" : "disabled",
      },
      realtime: { status: realtime.status, adapter: realtime.adapter },
      evolution: { status: assertEvolutionConfigured(evolution) ? "configured" : "degraded" },
      storage: { status: "up", provider: this.storage.provider },
      campaignScheduler: this.campaignQueue.enabled() ? "configured" : "disabled",
      timestamp: new Date().toISOString(),
    };
  }

  private async transitionTenant(
    id: string,
    next: TenantStatus,
    reason: string,
    current: AuthenticatedUser,
    action: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await lockControlLifecycle(tx, id);
      const tenant = await tx.tenant.findUnique({ where: { id } });
      if (!tenant) throw new NotFoundException("Tenant não encontrado.");
      if (await readControlPolicy(tx, id)) {
        if (!this.controlTenants)
          throw new ServiceUnavailableException({ code: "CONTROL_RUNTIME_REQUIRED" });
        if (!["ACTIVE", "SUSPENDED", "TERMINATED"].includes(next))
          throw new ConflictException({ code: "TENANT_STATUS_TRANSITION_INVALID" });
        return this.controlTenants.transitionInTransaction(
          tx,
          id,
          {
            expectedStatus: tenant.status,
            status: next as "ACTIVE" | "SUSPENDED" | "TERMINATED",
            reason,
            confirmSlug: tenant.slug,
          },
          current,
          action,
          true,
        );
      }
      if (tenant.status !== next && !tenantTransitions[tenant.status].includes(next))
        throw new ConflictException({ code: "TENANT_STATUS_TRANSITION_INVALID" });
      const now = new Date();
      const updated = await tx.tenant.update({
        where: { id },
        data: {
          status: next,
          authRevokedAt: now,
          suspensionReason: next === "SUSPENDED" ? reason : next === "ACTIVE" ? null : undefined,
          suspendedAt: next === "SUSPENDED" ? now : next === "ACTIVE" ? null : undefined,
          terminatedAt: next === "TERMINATED" ? now : undefined,
        },
      });
      await tx.platformAuditLog.create({
        data: {
          actorUserId: current.userId,
          actorPlatformRole: current.platformRole,
          action,
          targetType: "tenant",
          targetId: id,
          tenantId: id,
          metadataJson: sanitizeMetadata({ reason }) as Prisma.InputJsonValue,
        },
      });
      return updated;
    });
  }

  private async requireTenant(id: string) {
    const tenant = await this.prisma.tenant.findUnique({ where: { id } });
    if (!tenant) throw new NotFoundException("Tenant não encontrado.");
    return tenant;
  }

  private async contractFields(
    tx: Prisma.TransactionClient,
    plan: Awaited<ReturnType<PlatformService["activePlanOrThrow"]>>,
  ) {
    await tx.$queryRaw(Prisma.sql`SELECT id FROM "plans" WHERE id = ${plan.id} FOR SHARE`);
    const locked = await tx.plan.findUnique({ where: { id: plan.id } });
    if (
      !locked ||
      locked.status !== "ACTIVE" ||
      (locked.effectiveAt && locked.effectiveAt > new Date())
    )
      throw new ConflictException("O plano não está disponível para contratação.");
    if (locked.version !== plan.version || locked.updatedAt.getTime() !== plan.updatedAt.getTime())
      throw new ConflictException("O plano foi alterado. Atualize a tela antes de contratar.");
    if (!plan.version) return { commercialSnapshot: planSnapshot(plan) };
    const version = await tx.planVersion.findUnique({
      where: { planId_number: { planId: plan.id, number: plan.version } },
    });
    if (!version)
      throw new ConflictException(
        "Versão do plano indisponível. Atualize o plano antes de contratar.",
      );
    return {
      planVersionId: version.id,
      commercialSnapshot: version.snapshot as Prisma.InputJsonValue,
      compositionSnapshot:
        plan.composition === null ? Prisma.DbNull : (plan.composition as Prisma.InputJsonValue),
    };
  }

  private async activePlanOrThrow(id: string) {
    const plan = await this.prisma.plan.findFirst({ where: { id, status: "ACTIVE" } });
    if (!plan) throw new BadRequestException({ code: "PLAN_NOT_ACTIVE" });
    if (plan.effectiveAt && plan.effectiveAt > new Date())
      throw new BadRequestException({
        code: "PLAN_NOT_EFFECTIVE",
        message: "O plano ainda não entrou em vigor.",
      });
    return plan;
  }

  private async deleteTenantDatabase(tx: Prisma.TransactionClient, tenantId: string) {
    const root = await resolveRootTenantRegistry(this.config, tx);
    if (!root.tenantId || root.tenantId === tenantId)
      throw new ConflictException({ code: "ROOT_TENANT_DELETION_FORBIDDEN" });
    await assertLegacyControlAuthority(tx, tenantId);
    await cleanupTenantTaskExecutions(tx, tenantId);
    await cleanupTenantTelemetry(tx, tenantId);
    await deleteTenantWithExclusiveLogins(tx, tenantId);
  }

  private async assertDowngradeAllowed(
    tenantId: string | null,
    nextLimits: unknown,
    composition?: unknown,
    db: Prisma.TransactionClient | PrismaService = this.prisma,
  ) {
    if (!tenantId) return;
    const licenses = readProductLicenses(composition);
    if (!licenses.legacy) {
      const [seats, connections] = await Promise.all([
        db.productMembershipAccess.groupBy({
          by: ["productId"],
          where: {
            tenantId,
            active: true,
            membership: { status: "ACTIVE", user: { status: "ACTIVE" } },
          },
          _count: true,
        }),
        db.productConnectionAccess.groupBy({
          by: ["productId"],
          where: {
            tenantId,
            active: true,
            connection: { archivedAt: null, status: { not: "REMOVED" } },
          },
          _count: true,
        }),
      ]);
      if (
        seats.some((row) => {
          const p = licenses.products.find((p) => p.productId === row.productId);
          return !p || (!p.tenantLicense && row._count > p.users);
        }) ||
        connections.some((row) => {
          const p = licenses.products.find((p) => p.productId === row.productId);
          return !p || row._count > p.connections;
        })
      )
        throw new ConflictException({ code: "PRODUCT_DOWNGRADE_ALLOCATION_EXCEEDED" });
    }
    const usage = await this.entitlements.getUsage(tenantId);
    const limits = coerceLimits(nextLimits);
    const exceeded = Object.entries({
      maxUsers: usage.activeUsers,
      maxDepartments: usage.departments,
      maxConnections: usage.connections,
      maxCampaigns: usage.campaignsThisPeriod,
      maxContacts: usage.contacts,
      maxCampaignRecipients: usage.campaignRecipientsThisPeriod,
      maxStorageBytes: usage.storageBytes,
    }).filter(
      ([key, value]) =>
        (licenses.legacy || (key !== "maxUsers" && key !== "maxConnections")) &&
        value > limits[key as keyof typeof limits],
    );
    if (exceeded.length) {
      throw new ConflictException({ code: "PLAN_DOWNGRADE_LIMIT_EXCEEDED", details: exceeded });
    }
  }

  private async nextInvoiceNumber() {
    const year = new Date().getFullYear();
    const counter = await this.prisma.invoiceCounter.upsert({
      where: { year },
      update: { lastNumber: { increment: 1 } },
      create: { year, lastNumber: 1 },
    });
    return `INV-${year}-${String(counter.lastNumber).padStart(6, "0")}`;
  }

  private tenantAppUrl() {
    return (
      this.config.get<string>("TRIXUS_TENANT_APP_URL") ??
      this.config.get<string>("TRIXUS_PUBLIC_APP_URL") ??
      "http://localhost:5173"
    ).replace(/\/$/, "");
  }

  private tenantAdministratorInvitationEmailEnabled() {
    return (
      this.config.get<string>("TENANT_ADMIN_PROVISIONING_MODE")?.trim().toLowerCase() ===
      "invitation_email"
    );
  }

  private assertHandoffRateLimit(codeHash: string, now: number) {
    this.pruneExpiredHandoffAttempts(now);
    const attempt = this.failedHandoffAttempts.get(codeHash);
    if (
      (attempt && attempt.count >= 5) ||
      (!attempt && this.failedHandoffAttempts.size >= PlatformService.MAX_TRACKED_HANDOFF_CODES)
    ) {
      throw new HttpException(
        {
          code: "TOO_MANY_HANDOFF_ATTEMPTS",
          message: "Muitas tentativas de acesso temporário. Tente novamente em instantes.",
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private recordFailedHandoff(codeHash: string, now: number) {
    const attempt = this.failedHandoffAttempts.get(codeHash);
    if (attempt) {
      attempt.count += 1;
      return;
    }
    this.pruneExpiredHandoffAttempts(now);
    if (this.failedHandoffAttempts.size < PlatformService.MAX_TRACKED_HANDOFF_CODES) {
      this.failedHandoffAttempts.set(codeHash, { count: 1, resetAt: now + 60_000 });
    }
  }

  private pruneExpiredHandoffAttempts(now: number) {
    for (const [codeHash, attempt] of this.failedHandoffAttempts) {
      if (attempt.resetAt <= now) this.failedHandoffAttempts.delete(codeHash);
    }
  }
}

function hashPlatformToken(token: string) {
  return createHash("sha256").update(token.trim(), "utf8").digest("hex");
}

function pkceChallenge(verifier: string) {
  return createHash("sha256").update(verifier, "utf8").digest("base64url");
}

function safeTokenEquals(expected: string, actual: string) {
  const expectedBuffer = Buffer.from(expected, "utf8");
  const actualBuffer = Buffer.from(actual, "utf8");
  return (
    expectedBuffer.length === actualBuffer.length && timingSafeEqual(expectedBuffer, actualBuffer)
  );
}

function validatePlanConfig(features: unknown, limits: unknown) {
  return { features: coerceFeatures(features), limits: coerceLimits(limits) };
}

function paginated<T>(items: T[], total: number, page: number, pageSize: number) {
  return { items, total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
}

function normalizeSlug(value: string) {
  return value.trim().toLowerCase();
}

function normalizePlatformSlug(value: string) {
  return value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 63);
}

function tenantStatusForSubscription(status: string): "TRIAL" | "ACTIVE" | "SUSPENDED" | undefined {
  // Commercial delinquency alone must neither suspend nor reactivate a tenant.
  if (status === "PAST_DUE") return undefined;
  if (status === "TRIALING") return "TRIAL";
  if (["SUSPENDED", "EXPIRED", "CANCELLED"].includes(status)) return "SUSPENDED";
  return "ACTIVE";
}

function nullable(value?: string | null) {
  if (value === undefined) return undefined;
  return value?.trim() || null;
}

function normalizeNullableEmail(value?: string | null) {
  if (value === undefined) return undefined;
  return value?.trim().toLocaleLowerCase("en-US") || null;
}

function isValidRequiredEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function assertBcryptPasswordLength(value: string) {
  if (Buffer.byteLength(value, "utf8") > 72) {
    throw new BadRequestException("A senha deve possuir no máximo 72 bytes.");
  }
}

function normalizePlatformSettings(value: unknown) {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const settings = source as Record<string, unknown>;
  const readInteger = (key: "defaultTrialDays" | "defaultSubscriptionPeriodDays") => {
    const candidate = Number(settings[key]);
    return Number.isInteger(candidate) && candidate > 0
      ? candidate
      : DEFAULT_PLATFORM_SETTINGS[key];
  };
  const currency = typeof settings.defaultCurrency === "string" ? settings.defaultCurrency : "";
  return {
    defaultTrialDays: Math.min(90, readInteger("defaultTrialDays")),
    defaultSubscriptionPeriodDays: Math.min(366, readInteger("defaultSubscriptionPeriodDays")),
    defaultCurrency: /^[A-Z]{3}$/.test(currency)
      ? currency
      : DEFAULT_PLATFORM_SETTINGS.defaultCurrency,
  };
}

function addDays(date: Date, days: number) {
  return new Date(date.getTime() + days * 24 * 60 * 60_000);
}

function dateRange(from?: string, to?: string) {
  if (!from && !to) return undefined;
  return {
    ...(from ? { gte: new Date(from) } : {}),
    ...(to ? { lte: endOfDay(new Date(to)) } : {}),
  };
}

function endOfDay(date: Date) {
  const value = new Date(date);
  value.setHours(23, 59, 59, 999);
  return value;
}

function invoiceStatusForValues(
  totalCents: number,
  paidCents: number,
  released: boolean,
  dueAt: Date,
): "OPEN" | "PAID" | "OVERDUE" | "RELEASED" {
  if (released) return "RELEASED";
  if (paidCents >= totalCents) return "PAID";
  if (dueAt.getTime() < Date.now()) return "OVERDUE";
  return "OPEN";
}

function serializeTenant(tenant: {
  id: string;
  name: string;
  slug: string;
  status: string;
  createdAt: Date;
  updatedAt: Date;
  responsibleName?: string | null;
  responsibleEmail?: string | null;
  responsiblePhone?: string | null;
  responsibleTitle?: string | null;
  notes?: string | null;
  maxUsers?: number | null;
  maxConnections?: number | null;
  subscriptions?: Array<{
    status: string;
    plan: { id: string; code: string; name: string } | null;
    client?: CommercialClientSource | null;
  }>;
  _count?: { users?: number; messagingConnections?: number };
  customerCommercialProfile?: CommercialClientSource | null;
}) {
  const subscription = tenant.subscriptions?.[0] ?? null;
  return {
    id: tenant.id,
    name: tenant.name,
    slug: tenant.slug,
    status: tenant.status,
    plan: subscription?.plan ?? null,
    subscriptionStatus: subscription?.status ?? null,
    activeUsers: tenant._count?.users ?? 0,
    connections: tenant._count?.messagingConnections ?? 0,
    responsibleName: tenant.responsibleName ?? null,
    responsibleEmail: tenant.responsibleEmail ?? null,
    responsiblePhone: tenant.responsiblePhone ?? null,
    responsibleTitle: tenant.responsibleTitle ?? null,
    notes: tenant.notes ?? null,
    maxUsers: tenant.maxUsers ?? null,
    maxConnections: tenant.maxConnections ?? null,
    maxCampaigns: subscription
      ? coerceLimits((subscription as { limitsSnapshot?: unknown }).limitsSnapshot).maxCampaigns
      : 0,
    client: nullableCommercialCustomerView(
      subscription?.client ?? tenant.customerCommercialProfile,
    ),
    createdAt: tenant.createdAt,
    updatedAt: tenant.updatedAt,
  };
}

function serializePlan(plan: {
  id: string;
  code: string;
  name: string;
  description: string | null;
  status: string;
  billingPeriod: string;
  priceCents: number | null;
  currency: string;
  trialDays: number;
  features: unknown;
  limits: unknown;
  createdAt: Date;
  updatedAt: Date;
  archivedAt: Date | null;
  _count?: { subscriptions?: number };
}) {
  return {
    ...plan,
    features: coerceFeatures(plan.features),
    limits: coerceLimits(plan.limits),
  };
}

function serializeSubscription(subscription: {
  id: string;
  tenantId: string | null;
  planId: string;
  status: string;
  startsAt: Date;
  trialEndsAt: Date | null;
  currentPeriodStart: Date;
  currentPeriodEnd: Date;
  cancelAtPeriodEnd: boolean;
  indefinite: boolean;
  monthlyValueCents: number | null;
  discountCents: number;
  couponCode: string | null;
  notes: string | null;
  cancelledAt: Date | null;
  limitsSnapshot: unknown;
  featuresSnapshot: unknown;
  commercialSnapshot?: unknown;
  createdByUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
  tenant: { id: string; name: string; slug: string; status: string } | null;
  plan: {
    id: string;
    code: string;
    name: string;
    status: string;
    archivedAt: Date | null;
    billingPeriod: string;
  } | null;
  client?: CommercialClientSource | null;
  invoices?: Array<{ status: string; paidCents: number; totalCents: number; released: boolean }>;
}) {
  return {
    ...subscription,
    client: nullableCommercialCustomerView(subscription.client),
    tenant: subscription.tenant,
    plan: subscription.plan,
    type:
      (subscription.commercialSnapshot as { billingPeriod?: string } | null)?.billingPeriod ??
      subscription.plan?.billingPeriod ??
      "MONTHLY",
    grossValueCents: subscription.monthlyValueCents ?? 0,
    netValueCents: Math.max(0, (subscription.monthlyValueCents ?? 0) - subscription.discountCents),
    latestInvoice: subscription.invoices?.[0] ?? null,
    limitsSnapshot: coerceLimits(subscription.limitsSnapshot),
    featuresSnapshot: coerceFeatures(subscription.featuresSnapshot),
    inconsistent: !subscription.tenant || !subscription.plan,
  };
}

function serializeInvoice(invoice: {
  id: string;
  tenantId: string | null;
  subscriptionId: string;
  number: string;
  status: string;
  currency: string;
  subtotalCents: number;
  discountCents: number;
  totalCents: number;
  paidCents: number;
  released: boolean;
  releasedAt: Date | null;
  dueAt: Date;
  referenceDate: Date | null;
  reference: string | null;
  couponCode: string | null;
  notes: string | null;
  paidAt: Date | null;
  cancelledAt: Date | null;
  externalReference: string | null;
  createdAt: Date;
  updatedAt: Date;
  tenant: {
    id: string;
    name: string;
    slug: string;
    customerCommercialProfile?: CommercialClientSource | null;
  } | null;
  subscription:
    | ({
        plan: { id: string; code: string; name: string; status: string } | null;
        client?: CommercialClientSource | null;
      } & {
        id: string;
        tenantId: string | null;
        planId: string;
        status: string;
      })
    | null;
}) {
  return {
    ...invoice,
    tenant: invoice.tenant,
    subscription: invoice.subscription,
    client: nullableCommercialCustomerView(invoice.subscription?.client),
    inconsistent: !invoice.subscription || !invoice.subscription.plan,
  };
}

function jsonRecord(value: unknown): Record<string, boolean | number> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const result: Record<string, boolean | number> = {};
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === "boolean" || (typeof item === "number" && Number.isFinite(item))) {
      result[key] = item;
    }
  }
  return result;
}

function dashboardComponent(
  id: string,
  title: string,
  order: number,
  visualization: string,
  columns: number,
  dataSource: string,
  groupBy: string,
  valueMode = "count",
) {
  return {
    id,
    title,
    visible: true,
    order,
    visualization,
    columns,
    dataSource,
    groupBy,
    valueMode,
  };
}

const PLATFORM_DASHBOARD_VISUALIZATIONS = new Set([
  "columns",
  "bars",
  "line",
  "pie",
  "donut",
  "gauge",
  "table",
  "cards",
]);
const PLATFORM_DASHBOARD_GROUPS = new Map([
  ["platformKpis", "records"],
  ["clientVolumetry", "records"],
  ["hour", "messages"],
  ["clientVolume", "messages"],
  ["clientPercentage", "messages"],
  ["subscriptions", "records"],
  ["operation", "records"],
]);

function mergePlatformDashboardNativeAdditions(configuration: {
  schemaVersion: number;
  components: ReadonlyArray<{
    id: string;
    title: string;
    visible: boolean;
    order: number;
    visualization: string;
    columns: number;
    dataSource: string;
    groupBy: string;
    valueMode: string;
  }>;
}) {
  if (configuration.components.some((component) => component.id === "clientVolumetry")) {
    return configuration;
  }
  const addition = DEFAULT_PLATFORM_DASHBOARD_CONFIGURATION.components.find(
    (component) => component.id === "clientVolumetry",
  );
  if (!addition) return configuration;
  const components = configuration.components.map((component) => ({ ...component }));
  const trafficIndex = components.findIndex((component) => component.id === "traffic");
  components.splice(trafficIndex >= 0 ? trafficIndex + 1 : Math.min(2, components.length), 0, {
    ...addition,
  });
  return {
    schemaVersion: 1,
    components: components.map((component, order) => ({ ...component, order })),
  };
}

function validatePlatformDashboardConfiguration(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new BadRequestException("Configuração do Dashboard Platform inválida.");
  }
  const candidate = value as Record<string, unknown>;
  if (candidate.schemaVersion !== 1 || !Array.isArray(candidate.components)) {
    throw new BadRequestException("Versão da configuração do Dashboard Platform inválida.");
  }
  if (candidate.components.length > 100) {
    throw new BadRequestException("Quantidade de componentes do Dashboard Platform excedida.");
  }
  const ids = new Set<string>();
  const components = candidate.components.map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new BadRequestException("Componente do Dashboard Platform inválido.");
    }
    const component = item as Record<string, unknown>;
    const id = typeof component.id === "string" ? component.id.trim() : "";
    const title = typeof component.title === "string" ? component.title.trim() : "";
    const groupBy = String(component.groupBy ?? "");
    const dataSource = String(component.dataSource ?? "");
    if (
      !/^[a-zA-Z0-9_-]{1,80}$/.test(id) ||
      ids.has(id) ||
      !title ||
      title.length > 120 ||
      !Number.isInteger(component.order) ||
      Number(component.order) < 0 ||
      Number(component.order) >= 100 ||
      typeof component.visible !== "boolean" ||
      !PLATFORM_DASHBOARD_VISUALIZATIONS.has(String(component.visualization)) ||
      ![1, 2, 3, 4].includes(Number(component.columns)) ||
      PLATFORM_DASHBOARD_GROUPS.get(groupBy) !== dataSource ||
      !["count", "percentage"].includes(String(component.valueMode))
    ) {
      throw new BadRequestException("Propriedades do componente do Dashboard Platform inválidas.");
    }
    ids.add(id);
    return {
      id,
      title,
      visible: component.visible,
      order: Number(component.order),
      visualization: String(component.visualization),
      columns: Number(component.columns),
      dataSource,
      groupBy,
      valueMode: String(component.valueMode),
    };
  });
  return { schemaVersion: 1, components };
}

function readStoredPlatformDashboardConfiguration(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const stored = value as Record<string, unknown>;
  if (!Number.isInteger(stored.version) || Number(stored.version) < 1) return null;
  try {
    return {
      version: Number(stored.version),
      configuration: validatePlatformDashboardConfiguration(stored.configuration),
    };
  } catch {
    return null;
  }
}

function exactPercentages<T extends { total: number }>(items: T[], total: number) {
  if (total <= 0) return items.map((item) => ({ ...item, percentage: 0 }));
  const basisPoints = items.map((item, index) => {
    const exact = (item.total / total) * 10_000;
    const floored = Math.floor(exact);
    return { index, floored, remainder: exact - floored };
  });
  let missing = 10_000 - basisPoints.reduce((sum, item) => sum + item.floored, 0);
  for (const item of [...basisPoints].sort(
    (left, right) => right.remainder - left.remainder || left.index - right.index,
  )) {
    if (missing <= 0) break;
    basisPoints[item.index].floored += 1;
    missing -= 1;
  }
  return items.map((item, index) => ({
    ...item,
    percentage: basisPoints[index].floored / 100,
  }));
}

type PlatformDashboardPeriodQuery = Pick<PlatformDashboardQueryDto, "period" | "start" | "end">;
type CalendarDate = { year: number; month: number; day: number };

function platformDashboardRange(
  query: PlatformDashboardPeriodQuery,
  timezone: string,
  now = new Date(),
) {
  const period = query.period ?? "month";
  const today = calendarDateInTimezone(now, timezone);
  const todayStart = startOfDayInTimezone(today, timezone);
  if (period === "custom") {
    if (!query.start || !query.end) {
      throw new BadRequestException("Informe as datas inicial e final do período personalizado.");
    }
    const startDate = parseCalendarDate(query.start);
    const endDate = parseCalendarDate(query.end);
    const start = startOfDayInTimezone(startDate, timezone);
    const end = startOfDayInTimezone(shiftCalendarDate(endDate, 1), timezone);
    if (start >= end) throw new BadRequestException("Período personalizado inválido.");
    return { start, end };
  }
  if (period === "yesterday") {
    return { start: startOfDayInTimezone(shiftCalendarDate(today, -1), timezone), end: todayStart };
  }
  if (period === "week" || period === "previous_week") {
    const weekday = new Date(Date.UTC(today.year, today.month - 1, today.day)).getUTCDay();
    const currentStart = shiftCalendarDate(today, -weekday);
    if (period === "week") {
      return { start: startOfDayInTimezone(currentStart, timezone), end: now };
    }
    return {
      start: startOfDayInTimezone(shiftCalendarDate(currentStart, -7), timezone),
      end: startOfDayInTimezone(currentStart, timezone),
    };
  }
  if (period === "month" || period === "previous_month") {
    const currentStart = { ...today, day: 1 };
    if (period === "month") {
      return { start: startOfDayInTimezone(currentStart, timezone), end: now };
    }
    const previousStart = { ...shiftCalendarDate(currentStart, -1), day: 1 };
    return {
      start: startOfDayInTimezone(previousStart, timezone),
      end: startOfDayInTimezone(currentStart, timezone),
    };
  }
  if (period === "year" || period === "previous_year") {
    const year = period === "year" ? today.year : today.year - 1;
    return {
      start: startOfDayInTimezone({ year, month: 1, day: 1 }, timezone),
      end:
        period === "year"
          ? now
          : startOfDayInTimezone({ year: today.year, month: 1, day: 1 }, timezone),
    };
  }
  if (period === "7d" || period === "30d") {
    return {
      start: startOfDayInTimezone(shiftCalendarDate(today, -(period === "7d" ? 6 : 29)), timezone),
      end: now,
    };
  }
  return { start: todayStart, end: now };
}

function calendarDateInTimezone(date: Date, timezone: string): CalendarDate {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((item) => item.type === type)?.value);
  return { year: part("year"), month: part("month"), day: part("day") };
}

function startOfDayInTimezone(date: CalendarDate, timezone: string) {
  const utcMidnight = new Date(Date.UTC(date.year, date.month - 1, date.day));
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
    hourCycle: "h23",
  }).formatToParts(utcMidnight);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((item) => item.type === type)?.value);
  const localizedAsUtc = Date.UTC(
    part("year"),
    part("month") - 1,
    part("day"),
    part("hour"),
    part("minute"),
    part("second"),
  );
  return new Date(utcMidnight.getTime() - (localizedAsUtc - utcMidnight.getTime()));
}

function parseCalendarDate(value: string): CalendarDate {
  const [year, month, day] = value.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    !Number.isInteger(year) ||
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    throw new BadRequestException("Data do período inválida.");
  }
  return { year, month, day };
}

function shiftCalendarDate(date: CalendarDate, days: number): CalendarDate {
  const shifted = new Date(Date.UTC(date.year, date.month - 1, date.day + days));
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}
