import { ForbiddenException } from "@nestjs/common";
import { controlRootTenantId, ROOT_TENANT_REGISTRY_KEY } from "./control-root";

export const CONTROL_POLICY_PREFIX = "tenant_control_policy:";
export const CONTROL_MIGRATION_PREFIX = "tenant_control_migrated:";
export const CONTROL_LIMIT_KEYS = [
  "maxUsers",
  "maxDepartments",
  "maxConnections",
  "maxCampaigns",
  "maxContacts",
  "maxCampaignRecipients",
  "maxStorageBytes",
] as const;
export const CONTROL_FEATURE_KEYS = [
  "chat",
  "campaigns",
  "tickets",
  "subscriptions",
  "multipleConnections",
  "storage",
  "realtime",
  "contacts",
  "groups",
  "conversationHistory",
  "quickMessages",
  "appointments",
] as const;

export type ControlPolicy = {
  schemaVersion: 1;
  tenantId: string;
  revision: number;
  mode: "legacy" | "product_allocations";
  features: Record<(typeof CONTROL_FEATURE_KEYS)[number], boolean> & { telemetry?: boolean };
  limits: Record<(typeof CONTROL_LIMIT_KEYS)[number], number>;
  composition: unknown[] | null;
  compatibility: {
    subscriptionId: string | null;
    planId: string | null;
    planCode: string;
    status: string;
  };
};

export type ResolvedControlPolicy = ControlPolicy & {
  rootAvailability?: true;
  sourcePolicy?: ControlPolicy;
};

export type ControlPolicyReader = {
  platformSetting?: { findMany(args: unknown): Promise<Array<{ key: string; value: unknown }>> };
};

export function controlPolicyEnabled() {
  return process.env.TRIXUS_CONTROL_ENTITLEMENTS_ENABLED === "true";
}

function invalid(): never {
  throw new ForbiddenException({ code: "CONTROL_ENTITLEMENTS_INVALID" });
}

export function validateControlPolicy(value: unknown, tenantId: string): ControlPolicy {
  if (!value || typeof value !== "object" || Array.isArray(value)) return invalid();
  const row = value as ControlPolicy;
  if ("rootAvailability" in row || "sourcePolicy" in row) return invalid();
  if (
    row.schemaVersion !== 1 ||
    row.tenantId !== tenantId ||
    !Number.isSafeInteger(row.revision) ||
    row.revision < 1
  )
    return invalid();
  if (!["legacy", "product_allocations"].includes(row.mode)) return invalid();
  if (!row.features || typeof row.features !== "object" || Array.isArray(row.features))
    return invalid();
  if (!CONTROL_FEATURE_KEYS.every((key) => typeof row.features[key] === "boolean"))
    return invalid();
  if (row.features.telemetry !== undefined && typeof row.features.telemetry !== "boolean")
    return invalid();
  if (
    Object.keys(row.features).some(
      (key) => key !== "telemetry" && !CONTROL_FEATURE_KEYS.includes(key as never),
    )
  )
    return invalid();
  if (!row.limits || typeof row.limits !== "object" || Array.isArray(row.limits)) return invalid();
  if (
    !CONTROL_LIMIT_KEYS.every(
      (key) => Number.isSafeInteger(row.limits[key]) && row.limits[key] >= 0,
    )
  )
    return invalid();
  if (Object.keys(row.limits).some((key) => !CONTROL_LIMIT_KEYS.includes(key as never)))
    return invalid();
  if (row.mode === "legacy" ? row.composition !== null : !Array.isArray(row.composition))
    return invalid();
  const compatibility = row.compatibility;
  if (
    !compatibility ||
    typeof compatibility.planCode !== "string" ||
    typeof compatibility.status !== "string" ||
    (compatibility.planId !== null && typeof compatibility.planId !== "string") ||
    (compatibility.subscriptionId !== null && typeof compatibility.subscriptionId !== "string")
  )
    return invalid();
  return row;
}

/** One query observes migration marker and policy together; no commercial reads. */
export async function readControlPolicy(
  db: ControlPolicyReader,
  tenantId: string,
): Promise<ResolvedControlPolicy | null> {
  // Activation governs new migrations; persisted authority survives configuration rollback.
  if (typeof db.platformSetting?.findMany !== "function") {
    if (controlPolicyEnabled()) return invalid();
    return null;
  }
  const policyKey = CONTROL_POLICY_PREFIX + tenantId;
  const markerKey = CONTROL_MIGRATION_PREFIX + tenantId;
  const rows = await db.platformSetting.findMany({
    where: { key: { in: [policyKey, markerKey, ROOT_TENANT_REGISTRY_KEY] } },
    select: { key: true, value: true },
  });
  const policy = rows.find((row) => row.key === policyKey);
  const marker = rows.find((row) => row.key === markerKey);
  if (!marker && !policy) return null; // Explicitly not migrated.
  if (!marker || !policy) return invalid();
  const result = validateControlPolicy(policy.value, tenantId);
  const migration = marker.value as { revision?: unknown; tenantId?: unknown } | null;
  if (!migration || migration.tenantId !== tenantId || migration.revision !== result.revision)
    return invalid();
  return resolveControlAvailability(result, controlRootTenantId(rows) === tenantId);
}

/** Pure projection shared with administrative reconciliation; stored authority is unchanged. */
export function resolveControlAvailability(
  result: ControlPolicy,
  root: boolean,
): ResolvedControlPolicy {
  if (root)
    return {
      ...result,
      sourcePolicy: result,
      rootAvailability: true,
      mode: "legacy",
      composition: null,
      features: {
        ...Object.fromEntries(CONTROL_FEATURE_KEYS.map((key) => [key, true])),
        ...(typeof result.features.telemetry === "boolean"
          ? { telemetry: result.features.telemetry }
          : {}),
      } as ControlPolicy["features"],
    };
  return result;
}
