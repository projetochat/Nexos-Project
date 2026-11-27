import type { Prisma } from "../generated/prisma";
/** Append this connection to the scoped contact without replacing existing links. */
export function linkConversationContactConnection(
  tx: { contact: Pick<Prisma.TransactionClient["contact"], "update"> },
  tenantId: string,
  contact: { id: string; instance: string | null; instanceIds: string[] },
  connectionId: string,
) {
  return tx.contact.update({
    where: { tenantId_id: { tenantId: tenantId, id: contact.id } },
    data: {
      instance: contact.instance ?? connectionId,
      instanceIds: [...new Set([...contact.instanceIds, connectionId])],
    },
  });
}
