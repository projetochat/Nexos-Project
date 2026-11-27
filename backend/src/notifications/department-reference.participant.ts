import type { Prisma } from "../generated/prisma";

/** Domain-owned department reference operations; returns original lazy Prisma promises. */
export function detachDepartmentNotifications(
  tx: { notification: Pick<Prisma.TransactionClient["notification"], "updateMany"> },
  tenantId: string,
  departmentId: string,
) {
  return tx.notification.updateMany({
    where: { tenantId, departmentId },
    data: { departmentId: null },
  });
}
