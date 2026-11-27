import type { Prisma } from "../../generated/prisma";

/** Identity revokes only the Portal bindings of the deleted contact; never the shared identity or other bindings. */
export async function revokeContactPortalAccessesParticipant(
  tx: {
    customerPortalAccess: Pick<
      Prisma.TransactionClient["customerPortalAccess"],
      "findMany" | "updateMany"
    >;
    userInvitation: Pick<Prisma.TransactionClient["userInvitation"], "updateMany">;
    authSession: Pick<Prisma.TransactionClient["authSession"], "updateMany">;
  },
  contactId: string,
  tenantId: string,
) {
  const portalAccessIds = (
    await tx.customerPortalAccess.findMany({
      where: { tenantId, contactId },
      select: { id: true },
    })
  ).map((access) => access.id);
  if (!portalAccessIds.length) return;
  const revokedAt = new Date();
  await tx.userInvitation.updateMany({
    where: {
      tenantId,
      portalAccessId: { in: portalAccessIds },
      status: "PENDING",
    },
    data: { status: "REVOKED", revokedAt },
  });
  await tx.authSession.updateMany({
    where: { tenantId, portalAccessId: { in: portalAccessIds }, revokedAt: null },
    data: { revokedAt },
  });
  await tx.customerPortalAccess.updateMany({
    where: { tenantId, id: { in: portalAccessIds } },
    data: { active: false },
  });
}
