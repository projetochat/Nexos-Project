import test from "node:test";
import assert from "node:assert/strict";
import {
  collectOperationalSnapshot,
  operationalSnapshotPrometheus,
} from "./operational-snapshot.mjs";
function client({ broad = false } = {}) {
  const executed = [];
  const tx = {
    $executeRawUnsafe: async (sql) => {
      executed.push(sql);
    },
    $queryRawUnsafe: async (sql) => {
      if (sql.includes("r.rolsuper")) return [{ rolsuper: false, rolbypassrls: false }];
      if (sql.includes("has_table_privilege")) return [{ writes: false, creates: false }];
      if (sql.includes("pg_attribute")) return broad ? [{ attname: "payload" }] : [];
      if (sql.includes('FROM "outbox_events"'))
        return [{ status: "FAILED", count: "2", maxAttempts: "25", oldestPendingSeconds: "0" }];
      if (sql.includes('FROM "processor_event_deliveries"'))
        return ["DELIVERED", "SKIPPED", "UNKNOWN", "REJECTED"].map((status) => ({
          status,
          count: "1",
          maxAttempts: "2",
          oldestPendingSeconds: "0",
        }));
      if (sql.includes("FROM processor_ownership"))
        return [{ status: "BLOCKED", count: "1", expiredOwners: "0", heartbeatAgeSeconds: "1" }];
      if (sql.includes("FROM processor_subscriber_checkpoints"))
        return [{ status: "BACKFILLING", count: "1" }];
      throw Error("UNEXPECTED_QUERY");
    },
  };
  return { $transaction: async (fn) => fn(tx), executed };
}
test("retains actual durable states and only exports numeric aggregated samples", async () => {
  const db = client();
  const result = await collectOperationalSnapshot(db);
  assert.equal(db.executed[0], "SET TRANSACTION READ ONLY");
  assert.deepEqual(
    result.queues.delivery.map((row) => row.status),
    ["DELIVERED", "REJECTED", "SKIPPED", "UNKNOWN"],
  );
  assert.equal(result.queues.ownership[0].status, "BLOCKED");
  assert.equal(result.queues.checkpoint[0].status, "BACKFILLING");
  const text = operationalSnapshotPrometheus(result);
  assert.match(text, /status="UNKNOWN"/);
  assert.ok(!text.includes("tenantId"));
});
test("refuses observer credentials that can read unapproved columns", async () => {
  await assert.rejects(() => collectOperationalSnapshot(client({ broad: true })), /COLUMN_SCOPED/);
});

test("reads only queue list/zset lengths with no job data commands", async () => {
  const { collectRedisQueueSnapshot } = await import("./operational-snapshot.mjs");
  const commands = [];
  const redis = {
    pipeline: () => {
      const instance = {
        llen: (key) => {
          commands.push(["llen", key]);
          return instance;
        },
        zcard: (key) => {
          commands.push(["zcard", key]);
          return instance;
        },
        exec: async () => Array.from({ length: 8 }, (_, i) => [null, i]),
      };
      return instance;
    },
  };
  const rows = await collectRedisQueueSnapshot(redis);
  assert.equal(rows.length, 16);
  assert.ok(
    commands.every(
      ([command, key]) => ["llen", "zcard"].includes(command) && key.startsWith("bull:"),
    ),
  );
  assert.match(
    operationalSnapshotPrometheus({ queues: {}, redisQueues: rows }),
    /trixus_bullmq_jobs/,
  );
});
