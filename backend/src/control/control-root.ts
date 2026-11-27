import { ForbiddenException } from "@nestjs/common";
import { isUUID } from "class-validator";
import { ROOT_TENANT_REGISTRY_KEY } from "../auth/root-tenant-registry";
export { ROOT_TENANT_REGISTRY_KEY };
export function controlRootTenantId(rows: Array<{ key: string; value: unknown }>): string | null {
  const configured = process.env.TRIXUS_ROOT_TENANT_ID?.trim();
  if (configured) {
    if (!isUUID(configured))
      throw new ForbiddenException({ code: "ROOT_TENANT_CONFIGURATION_INVALID" });
    return configured;
  }
  const stored = rows.find((row) => row.key === ROOT_TENANT_REGISTRY_KEY);
  if (!stored) return null;
  const value = stored.value as { tenantId?: unknown } | null;
  if (!value || typeof value.tenantId !== "string" || !isUUID(value.tenantId))
    throw new ForbiddenException({ code: "ROOT_TENANT_CONFIGURATION_INVALID" });
  return value.tenantId;
}

export async function isControlRoot(
  db: {
    platformSetting: { findMany(args: unknown): Promise<Array<{ key: string; value: unknown }>> };
  },
  tenantId: string,
) {
  const rows = await db.platformSetting.findMany({
    where: { key: ROOT_TENANT_REGISTRY_KEY },
    select: { key: true, value: true },
  });
  return controlRootTenantId(rows) === tenantId;
}
