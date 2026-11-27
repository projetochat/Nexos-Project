import type { Prisma } from "../../generated/prisma";
import { ensureCustomerPortalRoleParticipant } from "./customer-portal-role.participant";
type PortalAssignment = Pick<
  Prisma.CustomerPortalAccessUncheckedCreateInput,
  "login" | "accessProfile" | "departmentId" | "branchId"
>;
type BindingWriter = {
  customerPortalAccess: Pick<Prisma.TransactionClient["customerPortalAccess"], "update">;
};
type RevocationWriter = BindingWriter & {
  userInvitation: Pick<Prisma.TransactionClient["userInvitation"], "updateMany">;
  authSession: Pick<Prisma.TransactionClient["authSession"], "updateMany">;
};
/** Identity-owned portal commands; caller resolves authorization, owns transaction and delivery outcomes. */
export async function preparePortalAccess(
  tx: BindingWriter & {
    customerPortalAccess: Pick<
      Prisma.TransactionClient["customerPortalAccess"],
      "update" | "create"
    >;
  },
  tenantId: string,
  customerId: string,
  contactId: string,
  existingAccessId: string | null,
  accessData: PortalAssignment & {
    active: boolean;
    revokedAt: null;
    userId: null;
    membershipId: null;
  },
) {
  return existingAccessId
    ? await tx.customerPortalAccess.update({
        where: { id: existingAccessId },
        data: accessData,
      })
    : await tx.customerPortalAccess.create({
        data: {
          tenantId: tenantId,
          customerId,
          contactId: contactId,
          ...accessData,
        },
      });
}
export async function revokePortalAccess(
  tx: RevocationWriter,
  tenantId: string,
  accessId: string,
  revokedAt: Date,
) {
  await tx.userInvitation.updateMany({
    where: { tenantId: tenantId, portalAccessId: accessId, status: "PENDING" },
    data: { status: "REVOKED", revokedAt },
  });
  await tx.authSession.updateMany({
    where: { tenantId: tenantId, portalAccessId: accessId, revokedAt: null },
    data: { revokedAt },
  });
  await tx.customerPortalAccess.update({
    where: { id: accessId },
    data: {
      active: false,
      revokedAt,
      userId: null,
      membershipId: null,
    },
  });
}
export async function deactivatePortalAssignment(
  tx: RevocationWriter,
  tenantId: string,
  accessId: string,
  accessData: PortalAssignment,
  revokedAt: Date,
) {
  await tx.customerPortalAccess.update({
    where: { id: accessId },
    data: { ...accessData, active: false },
  });
  await tx.userInvitation.updateMany({
    where: {
      tenantId: tenantId,
      portalAccessId: accessId,
      status: "PENDING",
    },
    data: { status: "REVOKED", revokedAt },
  });
  await tx.authSession.updateMany({
    where: { tenantId: tenantId, portalAccessId: accessId, revokedAt: null },
    data: { revokedAt },
  });
}
export function updatePortalAssignment(
  tx: BindingWriter,
  accessId: string,
  accessData: PortalAssignment,
) {
  return tx.customerPortalAccess.update({ where: { id: accessId }, data: accessData });
}
export async function createPortalInvitation(
  tx: RevocationWriter & {
    role: Pick<Prisma.TransactionClient["role"], "upsert">;
    rolePermission: Pick<Prisma.TransactionClient["rolePermission"], "createMany" | "deleteMany">;
  } & {
    userInvitation: Pick<Prisma.TransactionClient["userInvitation"], "create">;
  },
  tenantId: string,
  accessId: string,
  contactId: string,
  email: string,
  tokenHash: string,
  expiresAt: Date,
  invitedByMembershipId: string,
) {
  const role = await ensureCustomerPortalRoleParticipant(tx, tenantId);
  const revokedAt = new Date();
  await tx.customerPortalAccess.update({
    where: { id: accessId },
    data: { active: false },
  });
  await tx.authSession.updateMany({
    where: { tenantId: tenantId, portalAccessId: accessId, revokedAt: null },
    data: { revokedAt },
  });
  const created = await tx.userInvitation.create({
    data: {
      tenantId: tenantId,
      contactId: contactId,
      portalAccessId: accessId,
      email,
      roleId: role.id,
      tokenHash: tokenHash,
      expiresAt,
      invitedByMembershipId: invitedByMembershipId,
    },
  });
  return created;
}
export function revokeUndeliveredPortalInvitation(
  tx: { userInvitation: Pick<Prisma.TransactionClient["userInvitation"], "updateMany"> },
  tenantId: string,
  invitationId: string,
) {
  return tx.userInvitation.updateMany({
    where: { id: invitationId, tenantId, status: "PENDING" },
    data: { status: "REVOKED", revokedAt: new Date() },
  });
}
