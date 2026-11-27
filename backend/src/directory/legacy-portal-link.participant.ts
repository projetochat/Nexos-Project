import type { Prisma } from "../generated/prisma";
/** Legacy Contact portal projection only; Identity owns invitation/session validation. */
export function linkLegacyContactPortal(
  tx: { contact: Pick<Prisma.TransactionClient["contact"], "updateMany"> },
  tenantId: string,
  contactId: string,
  membershipId: string,
) {
  return tx.contact.updateMany({
    where: {
      id: contactId,
      tenantId: tenantId,
      archivedAt: null,
      active: true,
    },
    data: { portalMembershipId: membershipId, portalAccessActive: true },
  });
}
