import { Prisma } from "../generated/prisma";
type ConversionWriter = { $executeRaw(query: Prisma.Sql): Promise<number> };
/** Fixed owner-specific capitalization operations; joins the settings coordinator transaction. */
export const tasksRegistrationConversions = {
  automations: (tx: ConversionWriter, tenantId: string) =>
    tx.$executeRaw(
      Prisma.sql`UPDATE automation_rules SET name = UPPER(name), "updatedAt" = CURRENT_TIMESTAMP WHERE "tenantId" = ${tenantId} AND "archivedAt" IS NULL`,
    ),
};
