import type { Prisma } from "../../generated/prisma";
import {
  AGENT_PERMISSIONS,
  SUPERVISOR_PERMISSIONS,
  TENANT_ADMIN_PERMISSIONS,
} from "../permissions.constants";
export type InitialRoleWriter = {
  permission: Pick<Prisma.TransactionClient["permission"], "upsert">;
  role: Pick<Prisma.TransactionClient["role"], "upsert">;
  rolePermission: Pick<Prisma.TransactionClient["rolePermission"], "deleteMany" | "createMany">;
};
const roles = [
  ["tenant_admin", "Administrador", TENANT_ADMIN_PERMISSIONS],
  ["supervisor", "Supervisor", SUPERVISOR_PERMISSIONS],
  ["agent", "Atendente", AGENT_PERMISSIONS],
] as const;

/** Only system profile bootstrap; preserves the legacy replacement of assigned permissions. */
export async function seedInitialTenantRoles(
  tx: InitialRoleWriter,
  tenantId: string,
  departmentId: string,
) {
  const permissionIds = [...new Set(roles.flatMap(([, , permissions]) => permissions))];
  await Promise.all(
    permissionIds.map((permissionId) =>
      tx.permission.upsert({
        where: { id: permissionId },
        update: {},
        create: { id: permissionId, description: permissionId },
      }),
    ),
  );

  const entries = await Promise.all(
    roles.map(async ([key, name, permissions]) => {
      const role = await tx.role.upsert({
        where: { tenantId_key: { tenantId, key } },
        update: {
          name,
          system: true,
        },
        create: {
          id: `${tenantId}:${key}`,
          tenantId,
          key,
          name,
          system: true,
          ...(key === "agent" || key === "supervisor"
            ? { metadata: { departmentIds: [departmentId] } }
            : {}),
        },
      });
      await tx.rolePermission.deleteMany({ where: { roleId: role.id } });
      await tx.rolePermission.createMany({
        data: permissions.map((permissionId) => ({ roleId: role.id, permissionId })),
        skipDuplicates: true,
      });
      return [key, role] as const;
    }),
  );
  return Object.fromEntries(entries) as unknown as Record<
    "tenant_admin" | "supervisor" | "agent",
    { id: string }
  >;
}
