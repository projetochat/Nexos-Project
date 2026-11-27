import type { Prisma } from "../../generated/prisma";

export type DefaultDepartmentWriter = {
  department: Pick<Prisma.TransactionClient["department"], "upsert">;
};

/** Local transaction participant; never starts a transaction or a Chat worker. */
export function ensureDefaultTenantDepartment(tx: DefaultDepartmentWriter, tenantId: string) {
  return tx.department.upsert({
    where: { tenantId_name: { tenantId, name: "Atendimento" } },
    update: { active: true },
    create: {
      id: `${tenantId}:atendimento`,
      tenantId,
      name: "Atendimento",
      description: "Departamento padrão de atendimento.",
      color: "#3B82F6",
      active: true,
    },
  });
}
