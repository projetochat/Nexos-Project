import type { Prisma } from "../generated/prisma";

/** Notification reference cleanup participates in Identity's membership deletion transaction. */
export async function detachMembershipNotifications(
  tx: { notification: Pick<Prisma.TransactionClient["notification"], "updateMany"> },
  input: { tenantId: string; membershipId: string },
) {
  await tx.notification.updateMany({
    where: { tenantId: input.tenantId, membershipId: input.membershipId },
    data: { membershipId: null },
  });
}
