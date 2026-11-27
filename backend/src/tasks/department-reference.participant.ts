import type { Prisma } from "../generated/prisma";

/** Domain-owned department reference operations; returns original lazy Prisma promises. */
export function detachDepartmentAutomations(
  tx: { automationRule: Pick<Prisma.TransactionClient["automationRule"], "updateMany"> },
  tenantId: string,
  departmentId: string,
) {
  return tx.automationRule.updateMany({
    where: { tenantId, departmentId },
    data: { departmentId: null },
  });
}
