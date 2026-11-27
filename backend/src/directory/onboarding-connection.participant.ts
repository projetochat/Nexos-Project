import type { Prisma } from "../generated/prisma";
export function ensureOnboardingDepartmentConnection(
  tx: { departmentConnection: Pick<Prisma.TransactionClient["departmentConnection"], "upsert"> },
  tenantId: string,
  departmentId: string,
  connectionId: string,
) {
  return tx.departmentConnection.upsert({
    where: { tenantId_departmentId_connectionId: { tenantId, departmentId, connectionId } },
    create: { tenantId, departmentId, connectionId },
    update: {},
  });
}
