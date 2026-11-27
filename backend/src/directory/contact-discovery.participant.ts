import { contactPhoneForStorage } from "../common/phone-display";
import type { Prisma, Contact } from "../generated/prisma";

/** Directory owns the discovered-contact projection; joins the inbound message transaction. */
export async function upsertDiscoveredContact(
  tx: { contact: Pick<Prisma.TransactionClient["contact"], "update" | "upsert"> },
  input: {
    tenantId: string;
    existingContact: Pick<Contact, "id" | "name" | "instance" | "instanceIds"> | null;
    isGroup: boolean;
    externalChatId: string;
    senderPhone: string;
    canonicalPhone: string;
    connectionId: string;
    externalReference: string | null;
    groupDisplayName: string | null;
    directDisplayName: string | null;
    contactNameUpdated: boolean;
  },
) {
  return input.existingContact
    ? await tx.contact.update({
        where: { tenantId_id: { tenantId: input.tenantId, id: input.existingContact.id } },
        data: {
          phone: input.isGroup ? input.externalChatId : contactPhoneForStorage(input.senderPhone),
          name: input.isGroup
            ? input.groupDisplayName && input.existingContact.name === "Grupo WhatsApp"
              ? input.groupDisplayName
              : input.existingContact.name
            : input.contactNameUpdated && input.directDisplayName
              ? input.directDisplayName
              : undefined,
          instance: input.externalReference ?? input.existingContact.instance,
          instanceIds: Array.from(
            new Set([...(input.existingContact.instanceIds ?? []), input.connectionId]),
          ),
        },
      })
    : await tx.contact.upsert({
        where: {
          tenantId_normalizedPhone: {
            tenantId: input.tenantId,
            normalizedPhone: input.canonicalPhone,
          },
        },
        update: {
          name: input.isGroup ? (input.groupDisplayName ?? "Grupo WhatsApp") : undefined,
          phone: input.isGroup ? input.externalChatId : contactPhoneForStorage(input.senderPhone),
          instance: input.externalReference,
          instanceIds: [input.connectionId],
          archivedAt: null,
        },
        create: {
          tenantId: input.tenantId,
          name: input.isGroup
            ? (input.groupDisplayName ?? "Grupo WhatsApp")
            : (input.directDisplayName ?? input.senderPhone),
          phone: input.isGroup ? input.externalChatId : contactPhoneForStorage(input.senderPhone),
          normalizedPhone: input.canonicalPhone,
          instance: input.externalReference,
          instanceIds: [input.connectionId],
        },
      });
}
