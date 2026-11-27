import type { Prisma } from "../generated/prisma";
import type { ContactProfilePictureTarget } from "../contracts/directory-chat.v1";
type ContactUpdater = { contact: Pick<Prisma.TransactionClient["contact"], "updateMany"> };
/** Compare-and-set enrichment only; never overwrites a manually enriched name. */
export function updateContactProfilePicture(
  tx: ContactUpdater,
  tenantId: string,
  contact: Pick<ContactProfilePictureTarget, "id">,
  avatarUrl: string,
  refreshExisting: boolean,
) {
  return tx.contact.updateMany({
    where: refreshExisting
      ? {
          id: contact.id,
          tenantId: tenantId,
          OR: [{ avatarUrl: null }, { avatarUrl: "" }, { avatarUrl: { not: avatarUrl } }],
        }
      : {
          id: contact.id,
          tenantId: tenantId,
          OR: [{ avatarUrl: null }, { avatarUrl: "" }],
        },
    data: { avatarUrl },
  });
}
export function updatePlaceholderContactName(
  tx: ContactUpdater,
  tenantId: string,
  contact: Pick<ContactProfilePictureTarget, "id" | "name">,
  name: string,
) {
  return tx.contact.updateMany({
    where: {
      id: contact.id,
      tenantId: tenantId,
      name: contact.name,
    },
    data: { name },
  });
}
export function updateInboundContactProfilePicture(
  tx: ContactUpdater,
  tenantId: string,
  contactId: string,
  avatarUrl: string,
) {
  return tx.contact.updateMany({
    where: {
      tenantId: tenantId,
      id: contactId,
      OR: [{ avatarUrl: null }, { avatarUrl: { not: avatarUrl } }],
    },
    data: { avatarUrl },
  });
}
