import type { Prisma } from "../../generated/prisma";
/** Identity reference cleanup in Directory deletion after caller locks/previews existing rows. */
export function deleteDepartmentMemberships(
  tx: {
    departmentMembership: Pick<Prisma.TransactionClient["departmentMembership"], "deleteMany">;
  },
  tenantId: string,
  departmentId: string,
) {
  return tx.departmentMembership.deleteMany({ where: { tenantId, departmentId } });
}
export async function removeDepartmentIdentityReferences(
  tx: {
    role: Pick<Prisma.TransactionClient["role"], "update">;
    userInvitation: Pick<Prisma.TransactionClient["userInvitation"], "update">;
  },
  id: string,
  roles: Array<{ id: string; sanitizedMetadata: unknown }>,
  invitations: Array<{ id: string; departmentIds: string[] }>,
) {
  for (const role of roles) {
    await tx.role.update({
      where: { id: role.id },
      data: { metadata: role.sanitizedMetadata as Prisma.InputJsonValue },
    });
  }
  for (const invitation of invitations) {
    await tx.userInvitation.update({
      where: { id: invitation.id },
      data: { departmentIds: invitation.departmentIds.filter((item) => item !== id) },
    });
  }
}

export function assignDepartmentMembership(
  tx: { departmentMembership: Pick<Prisma.TransactionClient["departmentMembership"], "upsert"> },
  tenantId: string,
  departmentId: string,
  membershipId: string,
) {
  return tx.departmentMembership.upsert({
    where: { departmentId_membershipId: { departmentId, membershipId } },
    update: {},
    create: { tenantId, departmentId, membershipId },
  });
}
export function unassignDepartmentMembership(
  tx: {
    departmentMembership: Pick<Prisma.TransactionClient["departmentMembership"], "deleteMany">;
  },
  tenantId: string,
  departmentId: string,
  membershipId: string,
) {
  return tx.departmentMembership.deleteMany({ where: { tenantId, departmentId, membershipId } });
}
