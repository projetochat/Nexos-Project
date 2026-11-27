import type { Prisma } from "../generated/prisma";

/** Domain-owned department reference operations; returns original lazy Prisma promises. */
export function detachDepartmentTickets(
  tx: { ticket: Pick<Prisma.TransactionClient["ticket"], "updateMany"> },
  tenantId: string,
  departmentId: string,
) {
  return tx.ticket.updateMany({ where: { tenantId, departmentId }, data: { departmentId: null } });
}
