import { Prisma } from "../generated/prisma";

type DepartmentLockClient = Pick<Prisma.TransactionClient, "$queryRaw">;

export async function lockActiveDepartmentForConversation(
  tx: DepartmentLockClient,
  input: { tenantId: string; departmentId: string; connectionId: string },
) {
  const departments = await tx.$queryRaw<Array<{ id: string }>>(
    Prisma.sql`
      SELECT d.id
      FROM "departments" d
      WHERE d.id = ${input.departmentId}
        AND d."tenantId" = ${input.tenantId}
        AND d.active = true
        AND EXISTS (
          SELECT 1 FROM "messaging_connections" c
          WHERE c."tenantId" = d."tenantId" AND c.id = ${input.connectionId} AND c."archivedAt" IS NULL
        )
      FOR SHARE
    `,
  );
  return departments.length > 0;
}
