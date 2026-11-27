import { ConflictException } from "@nestjs/common";
import { Prisma } from "../generated/prisma";
import { resolveRootTenantRegistry, ROOT_TENANT_REGISTRY_KEY } from "../auth/root-tenant-registry";
type Writer = {
  $queryRaw<T = unknown>(query: Prisma.Sql): Promise<T>;
  $executeRaw(query: Prisma.Sql): Promise<number>;
};
/** No duplicated projection remains. Serialize canonical edits with commercial registration. */
export async function lockRootClientRegistration(
  tx: Writer,
  tenantId: string,
  customerId?: string,
) {
  await tx.$executeRaw(
    Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${ROOT_TENANT_REGISTRY_KEY}))`,
  );
  const links = await tx.$queryRaw<Array<{ id: string }>>(
    Prisma.sql`SELECT id FROM customer_commercial_profiles WHERE "customerTenantId"=${tenantId} ${customerId ? Prisma.sql`AND "customerId"=${customerId}` : Prisma.empty} LIMIT 1`,
  );
  if (!links.length) return false;
  const root = await resolveRootTenantRegistry(
    { get: <T>(key: string) => process.env[key] as T | undefined },
    {
      platformSetting: {
        findUnique: async () => {
          const rows = await tx.$queryRaw<Array<{ value: Prisma.JsonValue }>>(
            Prisma.sql`SELECT value FROM platform_settings WHERE key=${ROOT_TENANT_REGISTRY_KEY}`,
          );
          return rows[0] ?? null;
        },
      },
    },
  );
  if (root.tenantId !== tenantId)
    throw new ConflictException(
      "O perfil comercial pertence a outra configuração de raiz. Revise antes de editar.",
    );
  return true;
}
export async function refreshRootClientRegistration(
  tx: Writer,
  tenantId: string,
  customerId?: string,
) {
  const duplicates = await tx.$queryRaw<Array<{ document: string }>>(
    Prisma.sql`SELECT regexp_replace(coalesce(c.document,''),'[^0-9]','','g') AS document FROM customer_commercial_profiles p JOIN customers c ON c.id=p."customerId" AND c."tenantId"=p."customerTenantId" WHERE p."customerTenantId"=${tenantId} AND nullif(regexp_replace(coalesce(c.document,''),'[^0-9]','','g'),'') IS NOT NULL GROUP BY regexp_replace(coalesce(c.document,''),'[^0-9]','','g') HAVING COUNT(*)>1 LIMIT 1`,
  );
  if (duplicates.length)
    throw new ConflictException(
      "O documento já pertence a outro perfil comercial. Revise os cadastros sem mesclá-los automaticamente.",
    );
  return 0;
}
export async function refreshRootClientRegistrationNames(tx: Writer, tenantId: string) {
  return refreshRootClientRegistration(tx, tenantId);
}
