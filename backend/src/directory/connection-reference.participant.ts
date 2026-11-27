import type { Prisma } from "../generated/prisma";

/** Domain-owned connection reference cleanup; participates in the existing caller transaction. */
export async function removeConnectionFromContacts(
  tx: { contact: Pick<Prisma.TransactionClient["contact"], "findMany" | "update"> },
  tenantId: string,
  connectionId: string,
  externalReference: string | null,
) {
  const references = [...new Set([connectionId, externalReference].filter(Boolean))] as string[];
  const contacts = await tx.contact.findMany({
    where: {
      tenantId,
      OR: [{ instanceIds: { hasSome: references } }, { instance: { in: references } }],
    },
    select: { id: true, instance: true, instanceIds: true },
  });
  for (const contact of contacts) {
    const instanceIds = contact.instanceIds.filter((item) => !references.includes(item));
    const instance =
      contact.instance && references.includes(contact.instance)
        ? (instanceIds[0] ?? null)
        : contact.instance;
    await tx.contact.update({
      where: { id: contact.id },
      data: { instance, instanceIds },
    });
  }
  return contacts.length;
}
