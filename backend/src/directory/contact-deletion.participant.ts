import type { Prisma } from "../generated/prisma";
/** Compare-and-delete belongs to Directory; purge coordinator retains the surrounding atomic cleanup. */
export function deleteContactAtSnapshot(
  tx: { contact: Pick<Prisma.TransactionClient["contact"], "deleteMany"> },
  tenantId: string,
  id: string,
  updatedAt: Date,
) {
  return tx.contact.deleteMany({ where: { id, tenantId, updatedAt } });
}
