import { ConflictException, ForbiddenException, Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { readControlPolicy } from "../control/control-policy";

export type Limits = {
  maxUsers: number;
  maxDepartments: number;
  maxConnections: number;
  maxCampaigns: number;
  maxContacts: number;
  maxCampaignRecipients: number;
  maxStorageBytes: number;
};

export type Features = {
  telemetry?: boolean;
  subscriptions?: boolean;
  chat: boolean;
  campaigns: boolean;
  tickets: boolean;
  multipleConnections: boolean;
  storage: boolean;
  realtime: boolean;
  contacts: boolean;
  groups: boolean;
  conversationHistory: boolean;
  quickMessages: boolean;
  appointments: boolean;
};

@Injectable()
export class PlanEntitlementService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async getEntitlements(tenantId: string) {
    const policy = await readControlPolicy(this.prisma, tenantId);
    if (policy) {
      const tenant = await this.prisma.tenant.findUnique({
        where: { id: tenantId },
        select: {
          maxUsers: true,
          maxConnections: true,
          featureOverrides: true,
          limitOverrides: true,
        },
      });
      if (!tenant) throw new ForbiddenException({ code: "TENANT_NOT_OPERATIONAL" });
      const limits = { ...policy.limits };
      if (tenant.maxUsers != null) limits.maxUsers = tenant.maxUsers;
      if (tenant.maxConnections != null) limits.maxConnections = tenant.maxConnections;
      Object.assign(limits, coerceLimitOverrides(tenant.limitOverrides));
      return {
        ...policy.compatibility,
        limits,
        features: withChatCampaignDependency(
          policy.rootAvailability
            ? { ...policy.features }
            : mergeFeatureOverrides(policy.features, tenant.featureOverrides),
        ),
      };
    }
    const subscription = await this.prisma.tenantSubscription.findFirst({
      where: { tenantId, status: { in: ["TRIALING", "ACTIVE", "PAST_DUE", "SUSPENDED"] } },
      orderBy: { createdAt: "desc" },
      include: {
        plan: true,
        tenant: {
          select: {
            maxUsers: true,
            maxConnections: true,
            featureOverrides: true,
            limitOverrides: true,
          },
        },
      },
    });
    if (!subscription) {
      throw new ForbiddenException({ code: "PLAN_FEATURE_NOT_AVAILABLE" });
    }
    const limits = coerceLimits(subscription.limitsSnapshot);
    if (!subscription.tenant) {
      throw new ForbiddenException({ code: "TENANT_NOT_OPERATIONAL" });
    }
    if (subscription.tenant.maxUsers != null) limits.maxUsers = subscription.tenant.maxUsers;
    if (subscription.tenant.maxConnections != null) {
      limits.maxConnections = subscription.tenant.maxConnections;
    }
    Object.assign(limits, coerceLimitOverrides(subscription.tenant.limitOverrides));
    const features = mergeFeatureOverrides(
      coerceFeatures(subscription.featuresSnapshot),
      subscription.tenant.featureOverrides,
    );
    return {
      subscriptionId: subscription.id,
      planId: subscription.planId,
      planCode: subscription.plan.code,
      status: subscription.status,
      limits,
      features: withChatCampaignDependency(features),
    };
  }

  async getUsage(tenantId: string) {
    const periodStart = startOfMonth(new Date());
    const [
      activeUsers,
      departments,
      connections,
      contacts,
      customers,
      conversations,
      messagesThisPeriod,
      tickets,
      campaignsThisPeriod,
      campaignRecipientsThisPeriod,
      storage,
    ] = await this.prisma.$transaction([
      this.prisma.tenantMembership.count({
        where: { tenantId, status: "ACTIVE", user: { status: "ACTIVE" } },
      }),
      this.prisma.department.count({ where: { tenantId, active: true } }),
      this.prisma.messagingConnection.count({
        where: { tenantId, archivedAt: null, status: { not: "REMOVED" } },
      }),
      this.prisma.contact.count({ where: { tenantId, archivedAt: null } }),
      this.prisma.customer.count({ where: { tenantId, archivedAt: null } }),
      this.prisma.conversation.count({ where: { tenantId, archivedAt: null } }),
      this.prisma.message.count({ where: { tenantId, createdAt: { gte: periodStart } } }),
      this.prisma.ticket.count({ where: { tenantId, archivedAt: null } }),
      this.prisma.campaign.count({ where: { tenantId, createdAt: { gte: periodStart } } }),
      this.prisma.campaignRecipient.count({ where: { tenantId, createdAt: { gte: periodStart } } }),
      this.prisma.ticketAttachment.aggregate({
        where: { tenantId, deletedAt: null, status: "READY" },
        _sum: { sizeBytes: true },
      }),
    ]);
    return {
      activeUsers,
      departments,
      connections,
      contacts,
      customers,
      conversations,
      messagesThisPeriod,
      storageBytes: storage._sum.sizeBytes ?? 0,
      tickets,
      campaignsThisPeriod,
      campaignRecipientsThisPeriod,
    };
  }

  async assertTenantOperational(tenantId: string) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { status: true, authRevokedAt: true },
    });
    if (!tenant || !["ACTIVE", "TRIAL"].includes(tenant.status)) {
      throw new ForbiddenException({ code: "TENANT_NOT_OPERATIONAL" });
    }
  }

  async assertFeature(tenantId: string, feature: keyof Features) {
    await this.assertTenantOperational(tenantId);
    const entitlements = await this.getEntitlements(tenantId);
    if (!entitlements.features[feature]) {
      throw new ForbiddenException({ code: "PLAN_FEATURE_NOT_AVAILABLE" });
    }
  }

  async assertWithinLimit(
    tenantId: string,
    metric: keyof Limits,
    currentValue: number,
    increment = 1,
  ) {
    const entitlements = await this.getEntitlements(tenantId);
    const limit = entitlements.limits[metric];
    if (Number.isFinite(limit) && limit >= 0 && currentValue + increment > limit) {
      throw new ConflictException({ code: limitCode(metric), details: { limit, currentValue } });
    }
  }
}

/** Campanhas is a Chat screen; historical flags remain stored but do not gate access. */
export function withChatCampaignDependency<T extends { chat: boolean; campaigns: boolean }>(
  features: T,
): T {
  return { ...features, campaigns: features.chat };
}

export function mergeFeatureOverrides(base: Features, value: unknown): Features {
  const overrides = asRecord(value);
  return {
    ...base,
    ...(base.telemetry !== undefined || typeof overrides.telemetry === "boolean"
      ? {
          telemetry:
            typeof overrides.telemetry === "boolean"
              ? overrides.telemetry
              : base.telemetry === true,
        }
      : {}),
    ...(base.subscriptions !== undefined || typeof overrides.subscriptions === "boolean"
      ? {
          subscriptions:
            typeof overrides.subscriptions === "boolean"
              ? overrides.subscriptions
              : base.subscriptions === true,
        }
      : {}),
    chat: typeof overrides.chat === "boolean" ? overrides.chat : base.chat,
    campaigns: typeof overrides.campaigns === "boolean" ? overrides.campaigns : base.campaigns,
    tickets: typeof overrides.tickets === "boolean" ? overrides.tickets : base.tickets,
  };
}

export function coerceLimitOverrides(value: unknown): Partial<Limits> {
  const raw = asRecord(value);
  const result: Partial<Limits> = {};
  for (const key of LIMIT_KEYS) {
    if (!(key in raw)) continue;
    const parsed = typeof raw[key] === "number" ? raw[key] : Number.parseInt(String(raw[key]), 10);
    if (Number.isFinite(parsed) && parsed >= 0) result[key] = parsed;
  }
  return result;
}

export function coerceLimits(value: unknown): Limits {
  const raw = asRecord(value);
  return {
    maxUsers: readPositive(raw.maxUsers, 3),
    maxDepartments: readPositive(raw.maxDepartments, 2),
    maxConnections: readPositive(raw.maxConnections, 1),
    maxCampaigns: readPositive(raw.maxCampaigns, readPositive(raw.maxCampaignRecipients, 0)),
    maxContacts: readPositive(raw.maxContacts, 1000),
    maxCampaignRecipients: readPositive(raw.maxCampaignRecipients, 0),
    maxStorageBytes: readPositive(raw.maxStorageBytes, 50 * 1024 * 1024),
  };
}

export function coerceFeatures(value: unknown): Features {
  const raw = asRecord(value);
  return {
    ...(typeof raw.telemetry === "boolean" ? { telemetry: raw.telemetry } : {}),
    ...(typeof raw.subscriptions === "boolean" ? { subscriptions: raw.subscriptions } : {}),
    chat: raw.chat !== false,
    campaigns: raw.campaigns === true,
    tickets: raw.tickets !== false,
    multipleConnections: raw.multipleConnections === true,
    storage: raw.storage !== false,
    realtime: raw.realtime !== false,
    contacts: raw.contacts !== false,
    groups: raw.groups !== false,
    conversationHistory: raw.conversationHistory !== false,
    quickMessages: raw.quickMessages !== false,
    appointments: raw.appointments !== false,
  };
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function readPositive(value: unknown, fallback: number) {
  const parsed = typeof value === "number" ? value : Number.parseInt(String(value ?? ""), 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function startOfMonth(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function limitCode(metric: keyof Limits) {
  const codes: Record<keyof Limits, string> = {
    maxUsers: "PLAN_LIMIT_USERS_REACHED",
    maxDepartments: "PLAN_LIMIT_DEPARTMENTS_REACHED",
    maxConnections: "PLAN_LIMIT_CONNECTIONS_REACHED",
    maxCampaigns: "PLAN_LIMIT_CAMPAIGNS_REACHED",
    maxContacts: "PLAN_LIMIT_CONTACTS_REACHED",
    maxCampaignRecipients: "PLAN_LIMIT_CAMPAIGN_RECIPIENTS_REACHED",
    maxStorageBytes: "PLAN_LIMIT_STORAGE_REACHED",
  };
  return codes[metric];
}

export const LIMIT_KEYS: (keyof Limits)[] = [
  "maxUsers",
  "maxDepartments",
  "maxConnections",
  "maxCampaigns",
  "maxContacts",
  "maxCampaignRecipients",
  "maxStorageBytes",
];
