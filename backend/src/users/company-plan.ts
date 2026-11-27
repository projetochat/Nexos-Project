import type { PrismaService } from "../prisma/prisma.service";
import type { PlanEntitlementService } from "../platform/plan-entitlement.service";
import { readControlPolicy } from "../control/control-policy";
import { readProductLicenses } from "../platform/product-license";
const numericLimits = (value: unknown) => {
  const row =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  return Object.fromEntries(
    Object.entries(row).filter(
      ([key, v]) =>
        [
          "maxUsers",
          "maxConnections",
          "maxDepartments",
          "maxContacts",
          "maxCampaigns",
          "maxCampaignRecipients",
          "maxStorageBytes",
        ].includes(key) &&
        typeof v === "number" &&
        Number.isSafeInteger(v) &&
        v >= 0,
    ),
  );
};
/** Read-only, tenant-scoped projection. The controller admits only the original master. */
export async function companyPlan(
  prisma: PrismaService,
  entitlements: PlanEntitlementService,
  tenantId: string,
) {
  const policy = await readControlPolicy(prisma, tenantId);
  const contracted = policy?.sourcePolicy ?? policy;
  const subscription = await prisma.tenantSubscription.findFirst({
    where: {
      tenantId,
      ...(contracted?.compatibility.subscriptionId
        ? { id: contracted.compatibility.subscriptionId }
        : { status: { in: ["TRIALING", "ACTIVE", "PAST_DUE", "SUSPENDED"] } }),
    },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      status: true,
      startsAt: true,
      currentPeriodEnd: true,
      indefinite: true,
      limitsSnapshot: true,
      compositionSnapshot: true,
      commercialSnapshot: true,
      plan: { select: { name: true, code: true } },
    },
  });
  const [effective, users, connections, departments, contacts] = await Promise.all([
    policy || subscription ? entitlements.getEntitlements(tenantId) : null,
    prisma.tenantMembership.count({
      where: { tenantId, status: "ACTIVE", user: { status: "ACTIVE" } },
    }),
    prisma.messagingConnection.count({
      where: { tenantId, archivedAt: null, status: { not: "REMOVED" } },
    }),
    prisma.department.count({ where: { tenantId, active: true } }),
    prisma.contact.count({ where: { tenantId, archivedAt: null } }),
  ]);
  const licenses = readProductLicenses(
    contracted?.composition ?? subscription?.compositionSnapshot,
  );
  const frozen =
    subscription?.commercialSnapshot &&
    typeof subscription.commercialSnapshot === "object" &&
    !Array.isArray(subscription.commercialSnapshot)
      ? (subscription.commercialSnapshot as Record<string, unknown>)
      : {};
  const frozenName =
    typeof frozen.name === "string" && frozen.name.trim() && frozen.name.length <= 200
      ? frozen.name
      : null;
  return {
    subscription: subscription
      ? {
          id: subscription.id,
          planName: frozenName ?? subscription.plan.name,
          planCode: contracted?.compatibility.planCode ?? subscription.plan.code,
          status: subscription.status,
          startsAt: subscription.startsAt,
          currentPeriodEnd: subscription.indefinite ? null : subscription.currentPeriodEnd,
          indefinite: subscription.indefinite,
        }
      : null,
    licensing: {
      legacy: licenses.legacy,
      products: licenses.products.map((p) => ({
        name: p.productName,
        module: p.moduleKey,
        licenses: p.tenantLicense ? 1 : 0,
        users: p.users,
        connections: p.connections,
      })),
    },
    contractedLimits: numericLimits(contracted?.limits ?? subscription?.limitsSnapshot),
    effectiveLimits: effective ? numericLimits(effective.limits) : null,
    rootAvailability: policy?.rootAvailability === true,
    usage: { users, connections, departments, contacts },
  };
}
