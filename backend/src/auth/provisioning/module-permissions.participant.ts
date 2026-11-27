import type { Prisma } from "../../generated/prisma";
export function removeDisabledModulePermissions(
  tx: { rolePermission: Pick<Prisma.TransactionClient["rolePermission"], "deleteMany"> },
  tenantId: string,
  permissionIds: string[],
) {
  return tx.rolePermission.deleteMany({
    where: { role: { tenantId }, permissionId: { in: permissionIds } },
  });
}
