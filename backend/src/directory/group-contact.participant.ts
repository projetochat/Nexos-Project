import type { Prisma } from "../generated/prisma";
/** Directory-owned nested fragment. Preserves the original atomic Conversation+Contact rename.
 * Its only caller is checked by the build ownership guard; no arbitrary nested input is accepted. */
export function groupContactNameMutation(name: string) {
  return { update: { name } };
}
/** Directory-owned projection of a WhatsApp group; same uniqueness and archive semantics as caller. */
export function upsertGroupContact(
  tx: { contact: Pick<Prisma.TransactionClient["contact"], "upsert"> },
  input: {
    tenantId: string;
    groupJid: string;
    name: string;
    instance: string | null;
    avatarUrl: string | undefined;
  },
) {
  const { tenantId, groupJid, name, instance, avatarUrl } = input;
  return tx.contact.upsert({
    where: { tenantId_normalizedPhone: { tenantId, normalizedPhone: `group:${groupJid}` } },
    update: { name, phone: groupJid, avatarUrl, instance, archivedAt: null },
    create: {
      tenantId,
      name,
      phone: groupJid,
      normalizedPhone: `group:${groupJid}`,
      avatarUrl,
      instance,
    },
  });
}
export function fillGroupContactPicture(
  tx: { contact: Pick<Prisma.TransactionClient["contact"], "updateMany"> },
  tenantId: string,
  contactId: string,
  avatarUrl: string,
  expectedAvatarUrl?: string | null,
) {
  return tx.contact.updateMany({
    where: {
      tenantId,
      id: contactId,
      ...(expectedAvatarUrl === undefined
        ? { OR: [{ avatarUrl: null }, { avatarUrl: "" }] }
        : { avatarUrl: expectedAvatarUrl }),
    },
    data: { avatarUrl },
  });
}
