import type { PrismaService } from "../prisma/prisma.service";
import { ensureDefaultTenantDepartment } from "../crm/provisioning/default-department";
import { seedInitialTenantRoles } from "../auth/provisioning/initial-roles";

type Tx = Pick<PrismaService, "department" | "role" | "rolePermission" | "permission">;

/** Compatibility adapter: callers retain their current transaction and seed semantics. */
export async function seedTenantRoles(tx: Tx, tenantId: string) {
  const department = await ensureDefaultTenantDepartment({ department: tx.department }, tenantId);
  return seedInitialTenantRoles(
    { permission: tx.permission, role: tx.role, rolePermission: tx.rolePermission },
    tenantId,
    department.id,
  );
}
