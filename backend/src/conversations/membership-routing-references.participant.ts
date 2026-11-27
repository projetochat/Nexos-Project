import { Prisma } from "../generated/prisma";
/** Preserve routing/history references when Identity considers deleting a membership. */
export async function membershipRoutingReferenceCount(
  tx: Pick<Prisma.TransactionClient, "$queryRaw">,
  tenantId: string,
  membershipId: string,
) {
  const [row] = await tx.$queryRaw<Array<{ references: bigint }>>(Prisma.sql`SELECT (
    (SELECT count(*) FROM department_routing_policies WHERE "tenantId"=${tenantId} AND "cursorMembershipId"=${membershipId}) +
    (SELECT count(*) FROM department_routing_participants WHERE "tenantId"=${tenantId} AND "membershipId"=${membershipId}) +
    (SELECT count(*) FROM contact_routing_preferences WHERE "tenantId"=${tenantId} AND "preferredMembershipId"=${membershipId}) +
    (SELECT count(*) FROM membership_vacation_plans WHERE "tenantId"=${tenantId} AND ("membershipId"=${membershipId} OR "substituteMembershipId"=${membershipId})) +
    (SELECT count(*) FROM conversation_routing_states WHERE "tenantId"=${tenantId} AND ("preferredMembershipId"=${membershipId} OR "substituteMembershipId"=${membershipId})) +
    (SELECT count(*) FROM conversation_routing_history WHERE "tenantId"=${tenantId} AND "actorMembershipId"=${membershipId})
  )::bigint AS "references"`);
  const count = Number(row?.references);
  if (!Number.isSafeInteger(count) || count < 0)
    throw new Error("ROUTING_REFERENCE_COUNT_UNAVAILABLE");
  return count;
}
