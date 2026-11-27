import { Prisma } from "../generated/prisma";
/** Same transaction as successful tenant/root session creation. Does not edit registration timestamps. */
export async function recordMembershipAccess(
  tx: Pick<Prisma.TransactionClient, "$executeRaw">,
  membership: { id: string; tenantId: string; userId: string },
) {
  await tx.$executeRaw(
    Prisma.sql`UPDATE "tenant_memberships" SET "last_access_at" = GREATEST("last_access_at", CURRENT_TIMESTAMP) WHERE id = ${membership.id} AND "tenantId" = ${membership.tenantId} AND "userId" = ${membership.userId} AND status = 'ACTIVE'::"MembershipStatus"`,
  );
}
