import { Prisma } from "../../generated/prisma";
/** Joins the caller's transaction; SQL captures the deleted tenant's candidates and preserves every other access. */
export async function deleteTenantWithExclusiveLogins(
  tx: Pick<Prisma.TransactionClient, "$queryRaw">,
  tenantId: string,
) {
  const rows = await tx.$queryRaw<
    Array<{ result: { tenantId: string; deletedUserIds: string[] } }>
  >(Prisma.sql`SELECT public.delete_tenant_with_exclusive_logins(${tenantId}) AS result`);
  const result = rows[0]?.result;
  if (
    result?.tenantId !== tenantId ||
    !Array.isArray(result.deletedUserIds) ||
    result.deletedUserIds.some((id) => typeof id !== "string" || !id)
  )
    throw new Error("TENANT_LOGIN_CLEANUP_RECEIPT_INVALID");
  return result;
}
