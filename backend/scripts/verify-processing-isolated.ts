import "reflect-metadata";
import assert from "node:assert/strict";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { fork } from "node:child_process";
import { readFileSync } from "node:fs";
import { PrismaClient } from "../src/generated/prisma";
import { ProcessorOwnership } from "../src/processing/processor-ownership";
import { provisionProcessor } from "../src/processing/ownership-operator";
import { EventDeliveryLedger } from "../src/processing/event-delivery-ledger";
import {
  backfillRealtimeSubscriber,
  assertSubscriberReady,
  REALTIME_SUBSCRIBER,
} from "../src/processing/subscriber-checkpoint";
import { processorOwnershipStatements } from "../../scripts/architecture/processor-ownership-profile.mjs";
import { withMigrationExecutorLock } from "./migration-executor-lock.mjs";
const guard = () => {
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/trixus_test_architecture");
};
async function child() {
  guard();
  const db = new PrismaClient();
  const owner = new ProcessorOwnership(db, {
    ownerId: "proof",
    version: process.env.PROOF_VERSION!,
    epoch: 1n,
    ttlSeconds: 5,
  });
  try {
    await owner.acquire([process.env.PROOF_LANE!]);
    assert.match(process.env.PROOF_TABLE!, /^processing_effect_[a-f0-9]+$/);
    const effects = new PrismaClient({ datasourceUrl: process.env.PROOF_EFFECT_DATABASE_URL! });
    try {
      await effects.$executeRawUnsafe(
        `INSERT INTO "${process.env.PROOF_TABLE}"(id) VALUES($1)`,
        randomUUID(),
      );
    } finally {
      await effects.$disconnect();
    }
    process.send?.({ claimed: true });
  } catch (error) {
    process.send?.({ claimed: false, error: String(error) });
    await db.$disconnect();
    process.exit(0);
  }
  process.on("message", async (message) => {
    if (message === "drain") {
      await owner.drain();
      await owner.drain(true);
      await db.$disconnect();
      process.send?.({ drained: true });
      process.disconnect();
    }
  });
}
async function main() {
  guard();
  const db = new PrismaClient();
  const clients: PrismaClient[] = [];
  const children: ReturnType<typeof fork>[] = [];
  const nonce = randomBytes(6).toString("hex"),
    role = "trixus_processor_owner_" + nonce,
    effectTable = "processing_effect_" + nonce,
    lane = "proof." + nonce,
    retired = "trixus_retired_" + nonce;
  const receipt = createHash("sha256")
    .update("owned disposable retirement " + nonce)
    .digest("hex");
  const passed: string[] = [];
  try {
    const [marker] = await db.$queryRaw<
      Array<{ marker: string }>
    >`SELECT current_setting('trixus.architecture_disposable',true) AS marker`;
    assert.equal(marker.marker, process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN);
    await db.$executeRawUnsafe(`CREATE TABLE "${effectTable}"(id text PRIMARY KEY)`);
    await db.$executeRawUnsafe(
      `CREATE ROLE "${role}" LOGIN NOINHERIT PASSWORD '${randomBytes(24).toString("hex")}'`,
    );
    // Credentials are synthetic, never exported in proof output.
    const password = randomBytes(24).toString("hex");
    await db.$executeRawUnsafe(`ALTER ROLE "${role}" PASSWORD '${password}'`);
    await db.$executeRawUnsafe(`CREATE ROLE "${retired}" NOLOGIN NOINHERIT`);
    await db.$executeRawUnsafe("REVOKE TEMP ON DATABASE trixus_test_architecture FROM PUBLIC");
    for (const sql of processorOwnershipStatements({ role, database: "trixus_test_architecture" }))
      await db.$executeRawUnsafe(sql);
    await provisionProcessor(db, {
      lane,
      ownerId: "proof",
      epoch: 1n,
      sqlRole: role,
      versions: ["N"],
      retiredRoles: [retired],
      retirementReceipt: receipt,
    });
    const url = new URL(process.env.DATABASE_URL!);
    url.username = role;
    url.password = password;
    const worker = new PrismaClient({ datasourceUrl: url.toString() });
    clients.push(worker);
    await assert.rejects(worker.$queryRawUnsafe("SELECT * FROM processor_ownership"));
    await assert.rejects(
      worker.$executeRawUnsafe("CREATE TABLE forbidden_processor_write(id text)"),
    );
    await assert.rejects(worker.$queryRawUnsafe('SELECT "passwordHash" FROM users'));
    const spawnOwner = (version: string) =>
      new Promise<{ child: ReturnType<typeof fork>; claimed: boolean }>((resolve, reject) => {
        const cp = fork(__filename, ["--child"], {
          env: {
            ...process.env,
            DATABASE_URL: url.toString(),
            PROOF_LANE: lane,
            PROOF_TABLE: effectTable,
            PROOF_EFFECT_DATABASE_URL: process.env.DATABASE_URL,
            PROOF_VERSION: version,
          },
          stdio: ["ignore", "ignore", "pipe", "ipc"],
        });
        children.push(cp);
        cp.once("error", reject);
        cp.once("message", (message: { claimed: boolean }) => resolve({ child: cp, ...message }));
        cp.once("exit", (code) => {
          if (code) reject(Error("ownership child failed"));
        });
      });
    assert.equal((await spawnOwner("N-1")).claimed, false);
    const pair = await Promise.all([spawnOwner("N"), spawnOwner("N")]);
    assert.equal(
      pair.filter((x) => x.claimed).length,
      1,
      JSON.stringify(
        pair.map((x) => ({ claimed: x.claimed, error: (x as unknown as { error: string }).error })),
      ),
    );
    const [effects] = await db.$queryRawUnsafe<Array<{ n: bigint }>>(
      `SELECT count(*) n FROM "${effectTable}"`,
    );
    assert.equal(effects.n, 1n);
    const winner = pair.find((x) => x.claimed)!;
    await db.$executeRawUnsafe(
      `UPDATE processor_ownership SET "leaseUntil"=clock_timestamp()-interval '1 second' WHERE lane=$1`,
      lane,
    );
    assert.equal((await spawnOwner("N")).claimed, false);
    await new Promise<void>((resolve, reject) => {
      winner.child.once("message", (m) => {
        try {
          assert.deepEqual(m, { drained: true });
          resolve();
        } catch (e) {
          reject(e);
        }
      });
      winner.child.send("drain");
    });
    const successor = new ProcessorOwnership(worker, {
      ownerId: "proof",
      version: "N",
      epoch: 1n,
      ttlSeconds: 5,
    });
    await successor.acquire([lane]);
    await successor.renew();
    await successor.drain();
    assert.equal((await spawnOwner("N")).claimed, false);
    await successor.drain(true);
    // Retired control credentials and actual drained processes are required for epoch advance.
    await worker.$disconnect();
    await db.$executeRawUnsafe(`ALTER ROLE "${role}" NOLOGIN`);
    await provisionProcessor(db, {
      lane,
      ownerId: "proof",
      epoch: 2n,
      sqlRole: role,
      versions: ["N"],
      retiredRoles: [role, retired],
      retirementReceipt: receipt,
    });
    const [audit] = await db.$queryRawUnsafe<Array<{ n: bigint }>>(
      "SELECT count(*) n FROM processor_ownership_transitions WHERE lane=$1",
      lane,
    );
    assert.equal(audit.n, 2n);
    passed.push(
      "one physical effect from competing processes, incompatible N-1, expired admission blocked, drain, audited epoch transition, ownership SQL negative ACL",
    );

    const tenantId = "proof-" + nonce,
      ledger = new EventDeliveryLedger(db);
    const enqueue = async (eventId: string, subscriber = "a", aggregateKey = "one", version = 1) =>
      db.$transaction((tx) =>
        ledger.enqueue(tx, {
          tenantId,
          eventId,
          subscriber,
          aggregateKey,
          version,
          payload: { eventId },
        }),
      );
    await enqueue("first");
    await enqueue("second");
    await enqueue("first", "b");
    await enqueue("first");
    assert.equal(await ledger.claim(tenantId, "a", "second"), null);
    const first = await ledger.claim(tenantId, "a", "first");
    assert.ok(first);
    await assert.rejects(ledger.acknowledge({ ...first, eventId: "tampered" }), /IMMUTABLE/);
    await assert.rejects(
      ledger.acknowledge(first, async () => {
        throw Error("injected SQL effect failure");
      }),
    );
    assert.equal((await ledger.status(tenantId, "a", "first"))?.status, "PROCESSING");
    await ledger.acknowledge(first);
    assert.equal(await ledger.claim(tenantId, "a", "first"), null);
    assert.equal((await ledger.status(tenantId, "b", "first"))?.status, "PENDING");
    const subB = await ledger.claim(tenantId, "b", "first");
    assert.ok(subB);
    await ledger.acknowledge(subB);
    const second = await ledger.claim(tenantId, "a", "second");
    assert.ok(second);
    await ledger.acknowledge(second);
    await enqueue("unknown", "a", "unknown");
    const unknown = await ledger.claim(tenantId, "a", "unknown");
    assert.ok(unknown);
    await ledger.fail(unknown, "PROVIDER_ACK_LOST", "unknown");
    assert.equal(await ledger.claim(tenantId, "a", "unknown"), null);
    assert.equal((await ledger.status(tenantId, "a", "unknown"))?.status, "UNKNOWN");
    await enqueue("expired", "a", "expired");
    const expired = await ledger.claim(tenantId, "a", "expired");
    assert.ok(expired);
    await db.$executeRawUnsafe(
      `UPDATE processor_event_deliveries SET "processingUntil"=clock_timestamp()-interval '1 second' WHERE id=$1`,
      expired.id,
    );
    assert.equal(await ledger.claim(tenantId, "a", "expired"), null);
    assert.equal((await ledger.status(tenantId, "a", "expired"))?.status, "UNKNOWN");
    await assert.rejects(ledger.acknowledge(expired), /CLAIM_LOST/);
    await enqueue("version", "a", "version", 2);
    assert.equal(await ledger.claim(tenantId, "a", "version"), null);
    assert.equal((await ledger.status(tenantId, "a", "version"))?.status, "REJECTED");
    const [inbox] = await db.$queryRawUnsafe<Array<{ n: bigint }>>(
      'SELECT count(*) n FROM processor_inbox_receipts WHERE "tenantId"=$1',
      tenantId,
    );
    assert.equal(inbox.n, 3n);
    passed.push(
      "per-subscriber fanout, aggregate order, idempotent enqueue, ACK-loss duplicate suppression, atomic SQL failure, immutable claims, unknown retention, expired CAS, unsupported version DLQ",
    );

    const tenant = await db.tenant.create({
      data: { name: "Processing proof " + nonce, slug: "processing-proof-" + nonce },
    });
    const createdAt = new Date("2026-11-01T12:00:00.000Z");
    for (const [i, id] of ["old-a", "old-b"].entries())
      await db.outboxEvent.create({
        data: {
          id: nonce + id,
          aggregateId: nonce + id,
          tenantId: tenant.id,
          type: "realtime.publish.requested.v1",
          payload: { version: 1, target: { tenantId: tenant.id }, event: { name: id } },
          createdAt: new Date(createdAt.getTime() + i),
        },
      });
    await assert.rejects(assertSubscriberReady(db), /BACKFILL_REQUIRED/);
    const chunk1 = await backfillRealtimeSubscriber(db, receipt, 1);
    assert.equal(chunk1.complete, false);
    assert.equal(chunk1.count, 1);
    await assert.rejects(assertSubscriberReady(db), /BACKFILL_REQUIRED/);
    await assert.rejects(backfillRealtimeSubscriber(db, "f".repeat(64), 1), /RECEIPT_MISMATCH/);
    let chunk = await backfillRealtimeSubscriber(db, receipt, 1);
    while (!chunk.complete) chunk = await backfillRealtimeSubscriber(db, receipt, 1);
    assert.ok(chunk.count >= 2);
    await assertSubscriberReady(db);
    await db.$transaction((tx) =>
      ledger.enqueue(tx, {
        tenantId: tenant.id,
        eventId: nonce + "new-c",
        subscriber: REALTIME_SUBSCRIBER,
        aggregateKey: "tenantId:" + tenant.id,
        version: 1,
        payload: { version: 1 },
      }),
    );
    assert.equal(await ledger.claim(tenant.id, REALTIME_SUBSCRIBER, nonce + "new-c", true), null);
    for (const id of ["old-a", "old-b", "new-c"]) {
      const claim = await ledger.claim(tenant.id, REALTIME_SUBSCRIBER, nonce + id, true);
      assert.ok(claim);
      await ledger.acknowledge(claim);
    }
    passed.push(
      "chunked ordered backfill, durable restart cursor, producer readiness deny, old A/B before new C",
    );

    const releaseRole = "trixus_release_ledger_" + nonce,
      releasePassword = randomBytes(24).toString("hex");
    await db.$executeRawUnsafe(
      `CREATE ROLE "${releaseRole}" LOGIN SUPERUSER NOINHERIT PASSWORD '${releasePassword}'`,
    );
    const releaseUrl = new URL(process.env.DATABASE_URL!);
    releaseUrl.username = releaseRole;
    releaseUrl.password = releasePassword;
    const releaseDb = new PrismaClient({ datasourceUrl: releaseUrl.toString() });
    clients.push(releaseDb);
    let release!: () => void;
    const block = new Promise<void>((r) => {
      release = r;
    });
    let started!: () => void;
    const admitted = new Promise<void>((r) => {
      started = r;
    });
    const running = withMigrationExecutorLock(releaseDb, async () => {
      started();
      await block;
    });
    await admitted;
    await assert.rejects(
      withMigrationExecutorLock(releaseDb, async () => undefined),
      /BUSY/,
    );
    release();
    await running;
    await assert.rejects(
      withMigrationExecutorLock(releaseDb, async () => {
        throw Error("P1017 ambiguous work connection loss");
      }),
      /P1017/,
    );
    await assert.rejects(
      withMigrationExecutorLock(releaseDb, async () => undefined),
      /BUSY/,
    );
    // Proof-only guard retained for the recovery test; never age-clear it.
    passed.push("whole-pipeline migration concurrency and ambiguous work failure retain admission");
    process.stdout.write(
      JSON.stringify({
        passed,
        checks: passed.length,
        syntheticOnly: true,
        noCurrentEnvironment: true,
      }) + "\n",
    );
  } finally {
    for (const cp of children)
      if (cp.connected) {
        cp.kill("SIGKILL");
      }
    await Promise.all(clients.map((c) => c.$disconnect()));
    await db.$executeRawUnsafe(`DROP TABLE IF EXISTS "${effectTable}"`);
    await db.$disconnect();
  }
}
if (process.argv.includes("--child"))
  void child().catch(() => {
    process.exitCode = 1;
  });
else
  void main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
