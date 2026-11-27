import type { Prisma } from "../generated/prisma";
/** Preserve Chat messages when the owning Campaign is removed. */
export function detachCampaignMessageReferences(
  tx: { message: Pick<Prisma.TransactionClient["message"], "updateMany"> },
  tenantId: string,
  campaignId: string,
) {
  return tx.message.updateMany({
    where: { tenantId, campaignId },
    data: { campaignId: null, campaignRecipientId: null },
  });
}
