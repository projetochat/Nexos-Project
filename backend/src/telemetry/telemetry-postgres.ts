import { TelemetryDomainError } from "./telemetry-domain";
import { Prisma } from "../generated/prisma";
import type { TelemetryStore, TelemetryTransaction } from "./telemetry-store";
import type { EventRule, Occurrence, TelemetryEvent, VehicleBinding } from "./telemetry-domain";

export type TelemetryDatabase = Pick<Prisma.TransactionClient, "$queryRaw" | "$executeRaw">;
export interface TransactionHost {
  $transaction<T>(work: (db: TelemetryDatabase) => Promise<T>): Promise<T>;
}
export interface TelemetryDirectoryPort {
  membershipActive(tenantId: string, membershipId: string, db: TelemetryDatabase): Promise<boolean>;
}
/** Dedicated schema, no runtime DDL, no writes to Directory/Chat/Control tables. */
export class PostgresTelemetryStore implements TelemetryStore {
  constructor(
    private readonly db: TransactionHost,
    private readonly directory: TelemetryDirectoryPort,
  ) {}
  transaction<T>(work: (tx: TelemetryTransaction) => Promise<T>): Promise<T> {
    return this.db.$transaction((db) =>
      work({
        insertEventOnce: async (event: TelemetryEvent, key: string) => {
          const count = await db.$executeRaw(Prisma.sql`INSERT INTO trixus_telemetry.events
          (tenant_id,event_key,integration_id,event_data) VALUES
          (${event.tenantId},${key},${event.integrationId},${JSON.stringify(event)}::jsonb)
          ON CONFLICT (tenant_id,event_key) DO NOTHING`);
          if (count === 0) {
            const existing = await db.$queryRaw<Array<{ event_data: TelemetryEvent }>>(
              Prisma.sql`SELECT event_data FROM trixus_telemetry.events WHERE tenant_id=${event.tenantId} AND event_key=${key}`,
            );
            const old = existing[0]?.event_data;
            if (
              !old ||
              old.provider !== event.provider ||
              old.code !== event.code ||
              old.vehicleExternalId !== event.vehicleExternalId ||
              old.vehicleId !== event.vehicleId ||
              old.occurredAt !== event.occurredAt
            )
              throw new TelemetryDomainError("EVENT_IDENTITY_CONFLICT");
          }
          return count === 1;
        },
        findRule: async (tenantId, integrationId, code) => {
          const rows = await db.$queryRaw<
            Array<{ data: EventRule }>
          >(Prisma.sql`SELECT data FROM trixus_telemetry.rules
          WHERE tenant_id=${tenantId} AND integration_id=${integrationId} AND external_code=${code}`);
          return rows[0]?.data ?? null;
        },
        findVehicle: async (tenantId, integrationId, externalId, canonical = false) => {
          const rows = await db.$queryRaw<
            Array<{ data: VehicleBinding }>
          >(Prisma.sql`SELECT v.data FROM trixus_telemetry.vehicle_bindings v JOIN customers c ON c.id=v.customer_id AND c."tenantId"=v.tenant_id
          WHERE v.tenant_id=${tenantId} AND ${canonical ? Prisma.sql`(v.data->>'id'=${externalId} AND (v.integration_id IS NULL OR v.integration_id=${integrationId}))` : Prisma.sql`(v.integration_id=${integrationId} AND v.external_id=${externalId})`} AND v.data->>'active'='true' AND c."archivedAt" IS NULL AND c.status<>'CANCELLED'`);
          return rows[0]?.data ?? null;
        },
        quarantine: async (tenantId, key, reason) => {
          await db.$executeRaw(Prisma.sql`UPDATE trixus_telemetry.events SET quarantine_reason=${reason}
          WHERE tenant_id=${tenantId} AND event_key=${key}`);
        },
        saveOccurrence: async (record) => {
          await db.$executeRaw(Prisma.sql`INSERT INTO trixus_telemetry.occurrences
          (tenant_id,id,event_key,version,data) VALUES
          (${record.tenantId},${record.id},${record.eventKey},${record.version},${JSON.stringify(record)}::jsonb)`);
          for (const entry of record.timeline)
            await db.$executeRaw(Prisma.sql`INSERT INTO trixus_telemetry.history
          (tenant_id,occurrence_id,id,data) VALUES (${record.tenantId},${record.id},${entry.id},${JSON.stringify(entry)}::jsonb)`);
        },
        getOccurrence: async (tenantId, id) => {
          const rows = await db.$queryRaw<Array<{ data: Occurrence }>>(
            Prisma.sql`SELECT data FROM trixus_telemetry.occurrences WHERE tenant_id=${tenantId} AND id=${id}`,
          );
          return rows[0]?.data ?? null;
        },
        membershipActive: (tenantId, id) => this.directory.membershipActive(tenantId, id, db),
        compareAndSave: async (record, expectedVersion) => {
          const count = await db.$executeRaw(Prisma.sql`UPDATE trixus_telemetry.occurrences
          SET version=${record.version},data=${JSON.stringify(record)}::jsonb
          WHERE tenant_id=${record.tenantId} AND id=${record.id} AND version=${expectedVersion}`);
          if (count !== 1) return false;
          const entry = record.timeline[record.timeline.length - 1];
          await db.$executeRaw(Prisma.sql`INSERT INTO trixus_telemetry.history (tenant_id,occurrence_id,id,data)
          VALUES (${record.tenantId},${record.id},${entry.id},${JSON.stringify(entry)}::jsonb)`);
          return true;
        },
      }),
    );
  }
}
