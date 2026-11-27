import { ServiceUnavailableException } from "@nestjs/common";
import type { Prisma } from "../generated/prisma";

/** Tasks owns legacy-schema cleanup; caller keeps tenant deletion in the same transaction. */
export async function cleanupTenantTaskExecutions(
  tx: {
    $queryRaw: Prisma.TransactionClient["$queryRaw"];
    $executeRaw: Prisma.TransactionClient["$executeRaw"];
  },
  tenantId: string,
) {
  // Tasks may not be migrated yet. Cleanup is mandatory even with the feature disabled.
  const [tables] = await tx.$queryRaw<
    Array<{ history: boolean; deliveries: boolean; occurrences: boolean }>
  >`SELECT to_regclass('task_history') IS NOT NULL AS history,
             to_regclass('task_deliveries') IS NOT NULL AS deliveries,
             to_regclass('task_occurrences') IS NOT NULL AS occurrences`;
  const present = [tables.history, tables.deliveries, tables.occurrences];
  if (present.some(Boolean) && !present.every(Boolean)) {
    throw new ServiceUnavailableException({ code: "TASK_SCHEMA_INCOMPLETE" });
  }
  if (tables.history) {
    await tx.$executeRaw`DELETE FROM "task_history" WHERE "tenantId" = ${tenantId}`;
  }
  if (tables.deliveries) {
    await tx.$executeRaw`DELETE FROM "task_deliveries" WHERE "tenantId" = ${tenantId}`;
  }
  if (tables.occurrences) {
    await tx.$executeRaw`DELETE FROM "task_occurrences" WHERE "tenantId" = ${tenantId}`;
  }
}
