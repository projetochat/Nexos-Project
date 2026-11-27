import { ForbiddenException } from "@nestjs/common";
import { isUUID } from "class-validator";
export const ROOT_TENANT_REGISTRY_KEY = "root_tenant_registry";
type ConfigReader = { get<T>(key: string): T | undefined };
type RegistryReader = {
  platformSetting: {
    findUnique(args: {
      where: { key: string };
      select: { value: true };
    }): Promise<{ value: unknown } | null>;
  };
};
export async function resolveRootTenantRegistry(
  config: ConfigReader,
  prisma: RegistryReader,
): Promise<{ tenantId: string | null; source: "environment" | "registry" | "unconfigured" }> {
  const configured = config.get<string>("TRIXUS_ROOT_TENANT_ID")?.trim();
  if (configured) {
    if (!isUUID(configured))
      throw new ForbiddenException({ code: "ROOT_TENANT_CONFIGURATION_INVALID" });
    return { tenantId: configured, source: "environment" };
  }
  const stored = await prisma.platformSetting.findUnique({
    where: { key: ROOT_TENANT_REGISTRY_KEY },
    select: { value: true },
  });
  if (!stored) return { tenantId: null, source: "unconfigured" };
  const value = stored.value as { tenantId?: unknown } | null;
  if (!value || typeof value.tenantId !== "string" || !isUUID(value.tenantId))
    throw new ForbiddenException({ code: "ROOT_TENANT_CONFIGURATION_INVALID" });
  return { tenantId: value.tenantId, source: "registry" };
}

/** Shared authorization reader; does not depend on Control services or commercial policy. */
export async function isRegisteredRootTenant(
  db: {
    platformSetting?: { findMany(args: unknown): Promise<Array<{ key: string; value: unknown }>> };
  },
  tenantId: string,
) {
  if (!db.platformSetting) return false;
  const reader = db.platformSetting;
  const registration = await resolveRootTenantRegistry(
    { get: <T>(key: string) => process.env[key] as T | undefined },
    {
      platformSetting: {
        findUnique: async () => {
          const rows = await reader.findMany({
            where: { key: ROOT_TENANT_REGISTRY_KEY },
            select: { key: true, value: true },
          });
          return rows.find((row) => row.key === ROOT_TENANT_REGISTRY_KEY) ?? null;
        },
      },
    },
  );
  return registration.tenantId === tenantId;
}
