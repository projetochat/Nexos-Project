import {
  lockRootClientRegistration,
  refreshRootClientRegistrationNames,
} from "../platform/root-client-registration.participant";
import { Prisma } from "../generated/prisma";
type ConversionWriter = {
  $executeRaw(query: Prisma.Sql): Promise<number>;
  $queryRaw<T = unknown>(query: Prisma.Sql): Promise<T>;
};
/** Fixed owner-specific capitalization operations; joins the settings coordinator transaction. */
export const directoryRegistrationConversions = {
  contacts: (tx: ConversionWriter, tenantId: string) =>
    tx.$executeRaw(
      Prisma.sql`UPDATE "contacts" SET name = UPPER(name), "updatedAt" = CURRENT_TIMESTAMP WHERE "tenantId" = ${tenantId} AND "archivedAt" IS NULL AND "normalizedPhone" NOT LIKE 'group:%'`,
    ),
  contactCompanies: async (tx: ConversionWriter, tenantId: string) => {
    const linked = await lockRootClientRegistration(tx, tenantId);
    const count = await tx.$executeRaw(
      Prisma.sql`UPDATE "customers" SET name = UPPER(name), "updatedAt" = CURRENT_TIMESTAMP WHERE "tenantId" = ${tenantId} AND "archivedAt" IS NULL`,
    );
    if (linked) await refreshRootClientRegistrationNames(tx, tenantId);
    return count;
  },
  contactDepartments: (tx: ConversionWriter, tenantId: string) =>
    tx.$executeRaw(
      Prisma.sql`UPDATE "customer_departments" SET name = UPPER(name), "updatedAt" = CURRENT_TIMESTAMP WHERE "tenantId" = ${tenantId} AND "archivedAt" IS NULL`,
    ),
  contactProfiles: (tx: ConversionWriter, tenantId: string) =>
    tx.$executeRaw(
      Prisma.sql`UPDATE "contact_profiles" SET name = UPPER(name), "updatedAt" = CURRENT_TIMESTAMP WHERE "tenantId" = ${tenantId} AND "archivedAt" IS NULL`,
    ),
  departments: (tx: ConversionWriter, tenantId: string) =>
    tx.$executeRaw(
      Prisma.sql`UPDATE departments SET name = UPPER(name), "updatedAt" = CURRENT_TIMESTAMP WHERE "tenantId" = ${tenantId} AND active = TRUE`,
    ),
  tags: (tx: ConversionWriter, tenantId: string) =>
    tx.$executeRaw(
      Prisma.sql`UPDATE tags SET name = UPPER(name), "updatedAt" = CURRENT_TIMESTAMP WHERE "tenantId" = ${tenantId} AND "archivedAt" IS NULL`,
    ),
};
