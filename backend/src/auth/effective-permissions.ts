import { campaignLicenseModule } from "../contracts/commercial-module";
import { effectiveCentralPermissions, isCentralPermission } from "./central-permissions";
import { isRegisteredRootTenant } from "../auth/root-tenant-registry";
import { readProductLicenses } from "../platform/product-license";
import { readControlPolicy, type ControlPolicyReader } from "../control/control-policy";
import {
  isPermissionKey,
  TENANT_ADMIN_PERMISSIONS,
  type PermissionKey,
} from "./permissions.constants";
import { chatModulePermissionAllowed } from "./module-permissions";
import { coerceFeatures, mergeFeatureOverrides } from "../platform/plan-entitlement.service";

type RoleWithPermissions = {
  key: string;
  active?: boolean;
  permissions: Array<{ permissionId: string }>;
};

export function effectivePermissions(role: RoleWithPermissions): PermissionKey[] {
  if (role.active === false) return [];
  if (role.key === "tenant_admin") return [...TENANT_ADMIN_PERMISSIONS];
  return [
    ...new Set(
      role.permissions
        .map((permission) => permission.permissionId)
        .filter(isPermissionKey)
        .filter((key) => !isCentralPermission(key)),
    ),
  ];
}

type TenantSubscriptionReader = ControlPolicyReader & {
  productMembershipAccess?: {
    findMany(args: unknown): Promise<Array<{ productId: string }>>;
    count(args: unknown): Promise<number>;
  };
  tenantSubscription: {
    findFirst(
      args: unknown,
    ): Promise<{ featuresSnapshot: unknown; compositionSnapshot?: unknown } | null>;
  };
};

export async function moduleAwarePermissions(
  prisma: TenantSubscriptionReader,
  tenantId: string,
  featureOverrides: unknown,
  role: RoleWithPermissions,
  membershipId?: string,
): Promise<PermissionKey[]> {
  const root = prisma.platformSetting
    ? await isRegisteredRootTenant({ platformSetting: prisma.platformSetting }, tenantId)
    : false;
  const central = effectiveCentralPermissions(role, root);
  const permissions: PermissionKey[] = [...effectivePermissions(role), ...central];
  if (!permissions.length) return permissions;
  const control = await readControlPolicy(prisma, tenantId);
  const subscription = control
    ? { featuresSnapshot: control.features, compositionSnapshot: control.composition }
    : await prisma.tenantSubscription.findFirst({
        where: { tenantId, status: { in: ["TRIALING", "ACTIVE", "PAST_DUE", "SUSPENDED"] } },
        orderBy: { createdAt: "desc" },
        select: { featuresSnapshot: true, compositionSnapshot: true },
      });
  const features = control?.rootAvailability
    ? { ...control.features }
    : mergeFeatureOverrides(coerceFeatures(subscription?.featuresSnapshot), featureOverrides);
  const licenses = readProductLicenses(subscription?.compositionSnapshot);
  const licensedModules = new Set<string>();
  if (!licenses.legacy && role.key !== "customer_portal") {
    const assignments =
      membershipId && prisma.productMembershipAccess
        ? await prisma.productMembershipAccess.findMany({
            where: { tenantId, membershipId, active: true },
            select: { productId: true },
          })
        : [];
    for (const product of licenses.products) {
      if (product.tenantLicense) {
        licensedModules.add(product.moduleKey!);
        continue;
      }
      if (
        !product.users ||
        !assignments.some((a) => a.productId === product.productId) ||
        !prisma.productMembershipAccess
      )
        continue;
      const used = await prisma.productMembershipAccess.count({
        where: {
          tenantId,
          productId: product.productId,
          active: true,
          membership: { status: "ACTIVE", user: { status: "ACTIVE" } },
        },
      });
      if (used <= product.users) licensedModules.add(product.moduleKey!);
    }
  }
  const seatAllows = (permission: string) => {
    if (permission.startsWith("telemetry."))
      return (
        role.key !== "customer_portal" &&
        features.telemetry === true &&
        (licenses.legacy || licensedModules.has("telemetry"))
      );
    if (permission.startsWith("subscriptions.")) return features.subscriptions === true;
    if (permission.startsWith("ai_agents."))
      return (
        role.key !== "customer_portal" &&
        ((features.chat && (licenses.legacy || licensedModules.has("chat"))) ||
          (features.tickets && (licenses.legacy || licensedModules.has("tickets"))) ||
          (features.telemetry && (licenses.legacy || licensedModules.has("telemetry"))) ||
          features.subscriptions === true)
      );
    if (licenses.legacy || role.key === "customer_portal") return true;
    if (permission.startsWith("tickets.")) return licensedModules.has("tickets");
    if (permission.startsWith("campaigns."))
      return (
        licensedModules.has("chat") && licensedModules.has(campaignLicenseModule(licenses.products))
      );
    if (permission.startsWith("connections.")) return licensedModules.has("chat");
    return chatModulePermissionAllowed(permission, {
      ...features,
      chat: licensedModules.has("chat"),
    });
  };
  return permissions.filter(
    (permission) =>
      seatAllows(permission) &&
      (permission !== "tickets.configure" || features.tickets === true) &&
      (!permission.startsWith("tickets.dashboard.") || features.tickets === true) &&
      (!permission.startsWith("subscriptions.") || features.subscriptions === true) &&
      chatModulePermissionAllowed(permission, features) &&
      (role.key !== "tenant_admin" || features.chat || !permission.startsWith("campaigns.")) &&
      (role.key !== "tenant_admin" || features.tickets || !permission.startsWith("tickets.")),
  );
}
