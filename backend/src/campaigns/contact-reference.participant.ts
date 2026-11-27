import type { Prisma } from "../generated/prisma";

/** Campaign references participate in the caller's contact/conversation deletion transaction. */
export function deleteContactCampaignRecipients(
  tx: {
    campaignRecipient: Pick<
      Prisma.TransactionClient["campaignRecipient"],
      "deleteMany" | "updateMany"
    >;
  },
  tenantId: string,
  recipientIds: string[],
) {
  return tx.campaignRecipient.deleteMany({ where: { tenantId, id: { in: recipientIds } } });
}
export function detachCampaignMessages(
  tx: {
    campaignRecipient: Pick<
      Prisma.TransactionClient["campaignRecipient"],
      "deleteMany" | "updateMany"
    >;
  },
  tenantId: string,
  messageIds: string[],
) {
  return tx.campaignRecipient.updateMany({
    where: { tenantId, messageId: { in: messageIds } },
    data: { messageId: null },
  });
}

export function deleteConnectionCampaignRecipients(
  tx: { campaignRecipient: Pick<Prisma.TransactionClient["campaignRecipient"], "deleteMany"> },
  tenantId: string,
  campaignIds: string[],
) {
  return tx.campaignRecipient.deleteMany({ where: { tenantId, campaignId: { in: campaignIds } } });
}
export function deleteConnectionCampaigns(
  tx: { campaign: Pick<Prisma.TransactionClient["campaign"], "deleteMany"> },
  tenantId: string,
  connectionId: string,
) {
  return tx.campaign.deleteMany({ where: { tenantId, connectionId } });
}
