import { Prisma } from "../generated/prisma";
import type { TelemetryDirectoryPort } from "./telemetry-postgres";
/** Active membership, user and role are revalidated within each command transaction.
 * This port is read-only; SQL tenant isolation still depends on the explicit tenant predicate.
 */
export const telemetryDirectoryPort: TelemetryDirectoryPort = {
  async membershipActive(tenantId, membershipId, db) {
    const rows = await db.$queryRaw<
      Array<{ id: string }>
    >(Prisma.sql`SELECT m.id FROM tenant_memberships m
   JOIN users u ON u.id=m."userId" JOIN roles r ON r.id=m."roleId" WHERE m."tenantId"=${tenantId} AND m.id=${membershipId}
   AND m.status='ACTIVE' AND u.status='ACTIVE' AND r.active=true AND r.key<>'customer_portal'`);
    return rows.length === 1;
  },
};
