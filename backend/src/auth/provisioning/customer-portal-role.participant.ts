import type { Prisma } from "../../generated/prisma";

/** Identity-owned role catalogue participant; caller retains transaction and portal scope checks. */
export async function ensureCustomerPortalRoleParticipant(
  tx: {
    role: Pick<Prisma.TransactionClient["role"], "upsert">;
    rolePermission: Pick<Prisma.TransactionClient["rolePermission"], "createMany" | "deleteMany">;
  },
  tenantId: string,
) {
  const role = await tx.role.upsert({
    where: { tenantId_key: { tenantId, key: "customer_portal" } },
    create: {
      tenantId,
      key: "customer_portal",
      name: "Portal do cliente",
      description: "Acesso restrito do cliente aos próprios chamados.",
      system: true,
      active: true,
    },
    update: { active: true },
  });
  const portalPermissions = ["tickets.read", "tickets.create", "tickets.update"];
  await tx.rolePermission.deleteMany({
    where: { roleId: role.id, permissionId: { notIn: portalPermissions } },
  });
  await tx.rolePermission.createMany({
    data: portalPermissions.map((permissionId) => ({ roleId: role.id, permissionId })),
    skipDuplicates: true,
  });
  return role;
}
