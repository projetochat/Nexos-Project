import type { Prisma } from "../generated/prisma";
type TenantUpdater = { tenant: Pick<Prisma.TransactionClient["tenant"], "update"> };
/** Exact Control-owned field projections used by the existing identity/settings surfaces. */
export function materializeTenantTechnicalEmail(
  tx: TenantUpdater,
  tenantId: string,
  technicalEmail: string,
) {
  return tx.tenant.update({ where: { id: tenantId }, data: { technicalEmail } });
}
export function updateTenantTimezone(
  tx: TenantUpdater,
  tenantId: string,
  timezone: string | undefined,
) {
  return tx.tenant.update({
    where: { id: tenantId },
    data: { timezone },
    select: { timezone: true },
  });
}
export function revokeTenantAuthentication(
  tx: TenantUpdater,
  tenantId: string,
  authRevokedAt: Date,
) {
  return tx.tenant.update({ where: { id: tenantId }, data: { authRevokedAt } });
}
