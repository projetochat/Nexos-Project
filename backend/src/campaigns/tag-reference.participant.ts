import type { Prisma } from "../generated/prisma";
export function removeCampaignAudienceTag(
  tx: { campaign: Pick<Prisma.TransactionClient["campaign"], "update"> },
  tenantId: string,
  campaign: { id: string; audienceTagIds: string[] },
  tagId: string,
) {
  return tx.campaign.update({
    where: { tenantId_id: { tenantId, id: campaign.id } },
    data: { audienceTagIds: campaign.audienceTagIds.filter((item) => item !== tagId) },
  });
}
