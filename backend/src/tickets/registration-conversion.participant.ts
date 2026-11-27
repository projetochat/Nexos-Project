import { Prisma } from "../generated/prisma";
type ConversionWriter = { $executeRaw(query: Prisma.Sql): Promise<number> };
/** Fixed owner-specific capitalization operations; joins the settings coordinator transaction. */
export const ticketsRegistrationConversions = {
  ticketTitles: (tx: ConversionWriter, tenantId: string) =>
    tx.$executeRaw(
      Prisma.sql`UPDATE tickets SET title = UPPER(title), "updatedAt" = CURRENT_TIMESTAMP WHERE "tenantId" = ${tenantId}`,
    ),
};
