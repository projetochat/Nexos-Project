import { Prisma } from "../../generated/prisma";
type ConversionWriter = { $executeRaw(query: Prisma.Sql): Promise<number> };
/** Fixed owner-specific capitalization operations; joins the settings coordinator transaction. */
export const identityRegistrationConversions = {
  attendants: (tx: ConversionWriter, tenantId: string) =>
    tx.$executeRaw(
      Prisma.sql`UPDATE "tenant_memberships" tm SET presentation_name = UPPER(COALESCE(tm.presentation_name, u.name)), "updatedAt" = CURRENT_TIMESTAMP FROM users u, roles r WHERE tm."userId" = u.id AND tm."roleId" = r.id AND r."tenantId" = tm."tenantId" AND tm."tenantId" = ${tenantId} AND r.key <> 'customer_portal'`,
    ),
  accessProfiles: (tx: ConversionWriter, tenantId: string) =>
    tx.$executeRaw(
      Prisma.sql`UPDATE roles SET name = UPPER(name), "updatedAt" = CURRENT_TIMESTAMP WHERE "tenantId" = ${tenantId} AND key <> 'customer_portal'`,
    ),
};
