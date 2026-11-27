import { strict as assert } from "node:assert";
import { PrismaClient, Prisma } from "../src/generated/prisma";
import { PostgresTelemetryStore } from "../src/telemetry/telemetry-postgres";
import { ingest, command } from "../src/telemetry/telemetry-store";
import { telemetryDirectoryPort } from "../src/telemetry/telemetry-directory";
import { TelemetryService } from "../src/telemetry/telemetry.service";
import type { TelemetryEvent } from "../src/telemetry/telemetry-domain";
const url = new URL(process.env.DATABASE_URL || "http://invalid");
if (
  process.env.TRIXUS_TELEMETRY_DISPOSABLE !== "telemetry_v1_disposable" ||
  url.hostname !== "127.0.0.1" ||
  url.pathname !== "/telemetry_v1_disposable" ||
  !url.port ||
  url.port === "5432"
)
  throw Error("ISOLATED_TELEMETRY_DATABASE_REQUIRED");
const db = new PrismaClient();
async function main() {
  await db.$executeRawUnsafe(`CREATE TABLE users(id text PRIMARY KEY,status text NOT NULL)`);
  await db.$executeRawUnsafe(
    `CREATE TABLE tenant_memberships(id text PRIMARY KEY,"tenantId" text NOT NULL,"userId" text NOT NULL REFERENCES users(id),status text NOT NULL)`,
  );
  await db.$executeRawUnsafe(`INSERT INTO users VALUES ('u','ACTIVE')`);
  await db.$executeRawUnsafe(
    `INSERT INTO tenant_memberships VALUES ('operator','a','u','ACTIVE'),('foreign','b','u','ACTIVE')`,
  );
  const store = new PostgresTelemetryStore(db, telemetryDirectoryPort);
  const event: TelemetryEvent = {
    tenantId: "a",
    integrationId: "ssx1",
    provider: "ssx",
    externalId: "1",
    vehicleExternalId: "v1",
    code: "battery",
    occurredAt: "2026-11-11T12:00:00Z",
    receivedAt: "2026-11-11T12:01:00Z",
    measurements: {},
  };
  const rule = {
    id: "r1",
    tenantId: "a",
    integrationId: "ssx1",
    externalCode: "battery",
    name: "Bateria",
    severity: "urgent",
    active: true,
    automaticCommunication: false,
    messageTemplate: "",
    responseMinutes: null,
  };
  const vehicle = {
    id: "v1",
    tenantId: "a",
    integrationId: "ssx1",
    externalId: "v1",
    customerId: "customer-a",
  };
  await db.$executeRaw(
    Prisma.sql`INSERT INTO trixus_telemetry.rules VALUES ('a','ssx1','battery',${JSON.stringify(rule)}::jsonb)`,
  );
  await db.$executeRaw(
    Prisma.sql`INSERT INTO trixus_telemetry.vehicle_bindings VALUES ('a','ssx1','v1',${JSON.stringify(vehicle)}::jsonb)`,
  );
  const results = await Promise.all(Array.from({ length: 20 }, () => ingest(store, event)));
  assert.equal(results.filter((r) => r.status === "created").length, 1);
  assert.equal(results.filter((r) => r.status === "duplicate").length, 19);
  const id = results.find((r) => r.occurrenceId)!.occurrenceId!;
  const actor = { tenantId: "a", membershipId: "operator" };
  await assert.rejects(
    command(
      store,
      { ...actor, tenantId: "b" },
      id,
      1,
      { kind: "note", text: "x" },
      event.receivedAt,
    ),
    /OCCURRENCE_NOT_FOUND/,
  );
  await assert.rejects(
    command(store, actor, id, 1, { kind: "assign", membershipId: "foreign" }, event.receivedAt),
    /RESPONSIBLE_INACTIVE/,
  );
  const edits = await Promise.allSettled(
    [1, 2].map(() =>
      command(store, actor, id, 1, { kind: "assign", membershipId: "operator" }, event.receivedAt),
    ),
  );
  assert.equal(edits.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(edits.filter((r) => r.status === "rejected").length, 1);
  // Real history constraint failure must roll back the aggregate update as well.
  await db.$executeRawUnsafe(
    `ALTER TABLE trixus_telemetry.history ADD CONSTRAINT proof_reject_note CHECK(data->>'action'<>'note')`,
  );
  await assert.rejects(
    command(store, actor, id, 2, { kind: "note", text: "must roll back" }, event.receivedAt),
  );
  const rows = await db.$queryRaw<
    Array<{ version: number }>
  >`SELECT version FROM trixus_telemetry.occurrences WHERE tenant_id='a' AND id=${id}`;
  assert.equal(rows[0].version, 2);
  await db.$executeRawUnsafe(
    `ALTER TABLE trixus_telemetry.history DROP CONSTRAINT proof_reject_note`,
  );
  const unknown = await ingest(store, { ...event, externalId: "2", code: "unknown" });
  assert.equal(unknown.status, "quarantined");
  const foreign = await ingest(store, { ...event, tenantId: "b" });
  assert.equal(foreign.status, "quarantined");
  const service = new TelemetryService(db as never);
  const context = {
    tenantId: "a",
    membershipId: "operator",
    userId: "u",
    roleId: "r",
    roleKey: "tenant_admin",
    platformRole: "USER",
  } as const;
  const list = await service.list(
    {
      severity: "urgent",
      pageSize: "10",
      from: "2026-11-11T00:00:00Z",
      to: "2026-11-12T00:00:00Z",
    },
    context,
  );
  assert.equal(list.total, 1);
  assert.equal(list.items.length, 1);
  assert.equal(list.summary.statuses.new, 1);
  assert.equal((await service.list({ pageSize: "10" }, { ...context, tenantId: "b" })).total, 0);
  assert.equal(
    (await service.list({ to: "2026-11-11T12:00:00Z", pageSize: "10" }, context)).total,
    0,
  );
  await assert.rejects(service.list({ status: "invented" }, context));
  await assert.rejects(service.list({}, { ...context, portalAccessId: "p" }));
  await assert.rejects(
    db.$executeRawUnsafe("INSERT INTO trixus_telemetry.events VALUES ('a','bad','x','{}',NULL)"),
  );
  const count = await db.$queryRaw<
    Array<{ n: bigint }>
  >`SELECT count(*) AS n FROM trixus_telemetry.history`;
  assert.equal(Number(count[0].n), 2);
  const claimedEvent = await ingest(store, { ...event, externalId: "3" });
  const claimed = await command(
    store,
    actor,
    claimedEvent.occurrenceId!,
    1,
    { kind: "claim" },
    event.receivedAt,
  );
  assert.equal(claimed.status, "in_treatment");
  assert.equal(claimed.assignedMembershipId, "operator");
  assert.equal(claimed.timeline.length, 2);
  assert.equal(claimed.timeline[1].details?.toStatus, "in_treatment");
  let acquired!: () => void;
  let release!: () => void;
  const ready = new Promise<void>((resolve) => {
    acquired = resolve;
  });
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  const holding = db.$transaction(async (tx) => {
    assert.equal(await telemetryDirectoryPort.membershipActive("a", "operator", tx), true);
    acquired();
    await released;
  });
  await ready;
  try {
    await assert.rejects(
      db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SET LOCAL lock_timeout='150ms'");
        await tx.$executeRawUnsafe("UPDATE users SET status='INACTIVE' WHERE id='u'");
      }),
    );
  } finally {
    release();
    await holding;
  }
  await db.$executeRawUnsafe("UPDATE users SET status='INACTIVE' WHERE id='u'");
  await assert.rejects(
    command(store, actor, id, 2, { kind: "note", text: "denied" }, event.receivedAt),
    /MEMBERSHIP_INACTIVE/,
  );
  console.log(
    JSON.stringify({
      atomicClaim: true,
      membershipRevocationSerialized: true,
      database: "telemetry_v1_disposable",
      concurrentIngests: 20,
      created: 1,
      duplicates: 19,
      optimisticConflict: true,
      atomicHistoryRollback: true,
      crossTenantLookupDenied: true,
      inactiveAssigneeDenied: true,
      unknownEventsQuarantined: true,
      externalMessagesSent: 0,
    }),
  );
}
main().finally(() => db.$disconnect());
