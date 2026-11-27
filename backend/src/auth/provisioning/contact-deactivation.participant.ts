import type { Prisma } from "../../generated/prisma";

/** Identity-owned revocation of this contact only, including legacy portal membership.
 * Joins the contact transaction; never revokes unrelated portal links or internal sessions. */
export async function deactivateContactPortalAccess(
  tx: {
    customerPortalAccess: Pick<
      Prisma.TransactionClient["customerPortalAccess"],
      "findMany" | "updateMany"
    >;
    userInvitation: Pick<Prisma.TransactionClient["userInvitation"], "updateMany">;
    authSession: Pick<Prisma.TransactionClient["authSession"], "updateMany">;
    tenantMembership: Pick<Prisma.TransactionClient["tenantMembership"], "updateMany">;
  },
  tenantId: string,
  id: string,
  portalMembershipId: string | null,
) {
  const revokedAt = new Date();
  const portalAccessIds = (
    await tx.customerPortalAccess.findMany({
      where: { tenantId: tenantId, contactId: id },
      select: { id: true },
    })
  ).map((access) => access.id);
  if (portalAccessIds.length) {
    await tx.userInvitation.updateMany({
      where: {
        tenantId: tenantId,
        portalAccessId: { in: portalAccessIds },
        status: "PENDING",
      },
      data: { status: "REVOKED", revokedAt },
    });
    await tx.authSession.updateMany({
      where: {
        tenantId: tenantId,
        portalAccessId: { in: portalAccessIds },
        revokedAt: null,
      },
      data: { revokedAt },
    });
    await tx.customerPortalAccess.updateMany({
      where: { tenantId: tenantId, id: { in: portalAccessIds } },
      data: { active: false },
    });
  }
  if (portalMembershipId) {
    await tx.userInvitation.updateMany({
      where: {
        tenantId: tenantId,
        contactId: id,
        portalAccessId: null,
        status: "PENDING",
      },
      data: { status: "REVOKED", revokedAt },
    });
    const disabledMembership = await tx.tenantMembership.updateMany({
      where: {
        id: portalMembershipId,
        tenantId: tenantId,
        role: { key: "customer_portal" },
      },
      data: { status: "DISABLED" },
    });
    if (disabledMembership.count) {
      await tx.authSession.updateMany({
        where: {
          tenantId: tenantId,
          membershipId: portalMembershipId,
          portalAccessId: null,
          revokedAt: null,
        },
        data: { revokedAt },
      });
    }
  }
}
