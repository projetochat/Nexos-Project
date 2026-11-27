import { ConflictException } from "@nestjs/common";
import { Prisma } from "../generated/prisma";
/** Existing explicit Control tenant deletion only. Caller must validate authority/root protections.
 * This owner participant runs in the same transaction; module deactivation never calls it.
 */
export async function cleanupTenantTelemetry(tx: Prisma.TransactionClient, tenantId: string) {
  const [state] = await tx.$queryRaw<Array<{ present: number }>>(
    Prisma.sql`SELECT count(*)::int present FROM information_schema.tables WHERE table_schema='trixus_telemetry' AND table_name IN ('history','occurrences','events','rules','vehicle_bindings','dashboard_configurations','configuration_history','integrations')`,
  );
  if (state?.present === 0) return;
  if (state?.present !== 8) throw new ConflictException({ code: "TELEMETRY_SCHEMA_INCOMPLETE" });
  const tables = [
    "history",
    "occurrences",
    "events",
    "rules",
    "vehicle_bindings",
    "dashboard_configurations",
    "configuration_history",
    "integrations",
  ] as const;
  for (const table of tables)
    await tx.$executeRaw(
      Prisma.sql`DELETE FROM ${Prisma.raw("trixus_telemetry." + table)} WHERE tenant_id=${tenantId}`,
    );
}
