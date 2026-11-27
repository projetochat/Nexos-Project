import type { Prisma } from "../generated/prisma";

export function campaignAuthorshipSnapshotOperation(
  tx: { campaign: Pick<Prisma.TransactionClient["campaign"], "updateMany"> },
  input: { tenantId: string; membershipId: string; authorName: string },
) {
  return tx.campaign.updateMany({
    where: { tenantId: input.tenantId, createdByMembershipId: input.membershipId },
    data: { createdByNameSnapshot: input.authorName },
  });
}
