import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
/** Column grants are separate from business credentials. No payload, identity or error text is selected. */
export const observerColumns = Object.freeze({
  outbox_events: ["status", "attempts", "createdAt"],
  processor_event_deliveries: ["status", "attempts", "createdAt"],
  processor_ownership: ["state", "heartbeatAt", "leaseUntil"],
  processor_subscriber_checkpoints: ["state"],
});
const states = Object.freeze({
  outbox: ["PENDING", "PROCESSING", "PROCESSED", "FAILED"],
  delivery: [
    "PENDING",
    "PROCESSING",
    "ACKNOWLEDGED",
    "UNKNOWN",
    "REJECTED",
    "FAILED",
    "DONE",
    "APPLIED",
    "DELIVERED",
    "SKIPPED",
  ],
  ownership: ["READY", "RUNNING", "DRAINING", "DRAINED", "BLOCKED"],
  checkpoint: ["READY", "RUNNING", "COMPLETE", "COMPLETED", "FAILED", "BLOCKED", "BACKFILLING"],
});
export async function collectOperationalSnapshot(client) {
  return client.$transaction(
    async (tx) => {
      await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
      const [role] = await tx.$queryRawUnsafe(
        "SELECT r.rolsuper,r.rolbypassrls FROM pg_roles r WHERE r.rolname=current_user",
      );
      if (!role || role.rolsuper || role.rolbypassrls)
        throw Error("DEDICATED_UNPRIVILEGED_OBSERVER_REQUIRED");
      for (const [table, allowed] of Object.entries(observerColumns)) {
        const [authority] = await tx.$queryRawUnsafe(
          "SELECT has_table_privilege(current_user,$1::text,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS writes,has_schema_privilege(current_user,'public','CREATE') AS creates",
          table,
        );
        const forbidden = await tx.$queryRawUnsafe(
          "SELECT a.attname FROM pg_attribute a WHERE a.attrelid=$1::regclass AND a.attnum>0 AND NOT a.attisdropped AND NOT(a.attname::text=ANY($2::text[])) AND has_column_privilege(current_user,a.attrelid,a.attname,'SELECT')",
          table,
          allowed,
        );
        if (
          !authority ||
          authority.writes !== false ||
          authority.creates !== false ||
          forbidden.length
        )
          throw Error("COLUMN_SCOPED_OBSERVER_REQUIRED");
      }
      const rows = {};
      for (const [kind, table] of [
        ["outbox", "outbox_events"],
        ["delivery", "processor_event_deliveries"],
      ])
        rows[kind] = await tx.$queryRawUnsafe(
          `SELECT status::text AS status,count(*)::text AS count,coalesce(max(attempts),0)::text AS "maxAttempts",coalesce(max(extract(epoch FROM (clock_timestamp()-"createdAt"))) FILTER(WHERE status::text IN ('PENDING','PROCESSING')),0)::text AS "oldestPendingSeconds" FROM "${table}" GROUP BY status`,
        );
      rows.ownership = await tx.$queryRawUnsafe(
        `SELECT state AS status,count(*)::text AS count,count(*) FILTER(WHERE state='RUNNING' AND ("leaseUntil" IS NULL OR "leaseUntil"<clock_timestamp()))::text AS "expiredOwners",coalesce(max(extract(epoch FROM(clock_timestamp()-"heartbeatAt"))) FILTER(WHERE state='RUNNING'),0)::text AS "heartbeatAgeSeconds" FROM processor_ownership GROUP BY state`,
      );
      rows.checkpoint = await tx.$queryRawUnsafe(
        "SELECT state AS status,count(*)::text AS count FROM processor_subscriber_checkpoints GROUP BY state",
      );
      const result = {
        schemaVersion: 1,
        observedAt: new Date().toISOString(),
        scope:
          "durable SQL aggregates; excludes BullMQ-only jobs, session/token identifiers and business payload",
        queues: {},
      };
      for (const [kind, data] of Object.entries(rows)) {
        const merged = new Map();
        for (const row of data) {
          const status = states[kind].includes(row.status) ? row.status : "OTHER";
          const output = merged.get(status) ?? { status, count: 0 };
          for (const [name, raw] of Object.entries(row)) {
            if (name === "status") continue;
            const value = Number(raw);
            if (
              !Number.isFinite(value) ||
              value < 0 ||
              (!Number.isSafeInteger(value) &&
                name !== "oldestPendingSeconds" &&
                name !== "heartbeatAgeSeconds")
            )
              throw Error("INVALID_OBSERVER_AGGREGATE");
            output[name] =
              name === "count" || name === "expiredOwners"
                ? (output[name] ?? 0) + value
                : Math.max(output[name] ?? 0, value);
          }
          merged.set(status, output);
        }
        result.queues[kind] = [...merged.values()].sort((a, b) => a.status.localeCompare(b.status));
      }
      return result;
    },
    { maxWait: 2000, timeout: 5000 },
  );
}
/** Read-only list/zset lengths for the two queues actually used by this repository. No job hashes/payloads. */
export async function collectRedisQueueSnapshot(redis, prefix = "bull") {
  if (!/^[a-z][a-z0-9-]{0,63}$/.test(prefix)) throw Error("EXPLICIT_QUEUE_PREFIX_REQUIRED");
  const result = [];
  for (const queue of ["messaging-outbound", "campaign-dispatch"]) {
    const pipeline = redis.pipeline();
    const keys = [
      ["waiting", "llen", "wait"],
      ["active", "llen", "active"],
      ["paused", "llen", "paused"],
      ["delayed", "zcard", "delayed"],
      ["failed", "zcard", "failed"],
      ["completed", "zcard", "completed"],
      ["prioritized", "zcard", "prioritized"],
      ["waiting_children", "zcard", "waiting-children"],
    ];
    for (const [, command, suffix] of keys) pipeline[command](`${prefix}:${queue}:${suffix}`);
    const rows = await pipeline.exec();
    if (!rows || rows.length !== keys.length) throw Error("QUEUE_OBSERVATION_UNAVAILABLE");
    for (let i = 0; i < rows.length; i++) {
      const [error, count] = rows[i];
      if (error || !Number.isSafeInteger(count) || count < 0)
        throw Error("QUEUE_OBSERVATION_UNAVAILABLE");
      result.push({ queue, status: keys[i][0], count });
    }
  }
  return result;
}
export function operationalSnapshotPrometheus(snapshot) {
  const lines = [];
  for (const [kind, rows] of Object.entries(snapshot.queues))
    for (const row of rows)
      for (const [key, value] of Object.entries(row))
        if (key !== "status")
          lines.push(
            `trixus_durable_${key.replace(/[A-Z]/g, (m) => "_" + m.toLowerCase())}{kind=${JSON.stringify(kind)},status=${JSON.stringify(row.status)}} ${value}`,
          );
  for (const row of snapshot.redisQueues ?? [])
    lines.push(
      `trixus_bullmq_jobs{queue=${JSON.stringify(row.queue)},status=${JSON.stringify(row.status)}} ${row.count}`,
    );
  return lines.join("\n") + "\n";
}
async function main() {
  let client, redis;
  try {
    if (process.env.TRIXUS_OPERATIONAL_OBSERVER_ENABLED !== "true")
      throw Error("EXPLICIT_OBSERVER_REQUIRED");
    const url = new URL(process.env.TRIXUS_OBSERVER_DATABASE_URL ?? "");
    if (
      !["postgres:", "postgresql:"].includes(url.protocol) ||
      url.searchParams.getAll("connection_limit").join() !== "1"
    )
      throw Error("OBSERVER_POOL_ONE_REQUIRED");
    const require = createRequire(import.meta.url);
    const { PrismaClient } = require("../../backend/src/generated/prisma");
    client = new PrismaClient({ datasources: { db: { url: url.toString() } } });
    const snapshot = await collectOperationalSnapshot(client);
    if (process.env.TRIXUS_OBSERVER_REDIS_URL) {
      const Redis = require("../../backend/node_modules/ioredis");
      redis = new Redis(process.env.TRIXUS_OBSERVER_REDIS_URL, {
        lazyConnect: true,
        enableReadyCheck: false,
        enableOfflineQueue: false,
        retryStrategy: () => null,
        maxRetriesPerRequest: 0,
        connectTimeout: 750,
        commandTimeout: 750,
      });
      redis.on("error", () => {});
      await redis.connect();
      snapshot.redisQueues = await collectRedisQueueSnapshot(redis);
    }
    process.stdout.write(
      process.argv.includes("--prometheus")
        ? operationalSnapshotPrometheus(snapshot)
        : JSON.stringify(snapshot) + "\n",
    );
  } catch {
    process.stderr.write(
      "OPERATIONAL_OBSERVER_FAILED: inspect dependency/role/pool without exposing connection details.\n",
    );
    process.exitCode = 1;
  } finally {
    redis?.disconnect();
    await client?.$disconnect();
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url)
  void main();
