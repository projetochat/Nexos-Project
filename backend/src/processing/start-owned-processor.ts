import { PrismaClient } from "../generated/prisma";
import { ProcessorOwnership } from "./processor-ownership";
import { assertRuntimePoolBudget } from "./runtime-pool-budget";
/** Strict prepared entry. A stale lease blocks replacement until actual drain/retirement. */
export async function startOwnedProcessor<T extends { close(): Promise<void> }>(
  lanes: readonly string[],
  boot: () => Promise<T>,
) {
  const ownerId = process.env.TRIXUS_PROCESSOR_OWNER_ID,
    version = process.env.TRIXUS_PROCESSOR_VERSION;
  const rawEpoch = process.env.TRIXUS_PROCESSOR_EPOCH;
  if (!ownerId || !version || !rawEpoch || !/^[1-9]\d*$/.test(rawEpoch))
    throw Error("EXPLICIT_PROCESSOR_OWNERSHIP_REQUIRED");
  const ttlSeconds = Number(process.env.TRIXUS_PROCESSOR_LEASE_SECONDS ?? 30);
  if (!Number.isInteger(ttlSeconds) || ttlSeconds < 5 || ttlSeconds > 300)
    throw Error("PROCESSOR_LEASE_INVALID");
  const controlUrl = new URL(process.env.TRIXUS_PROCESSOR_OWNERSHIP_DATABASE_URL ?? "");
  const businessUrl = new URL(process.env.DATABASE_URL ?? "");
  assertRuntimePoolBudget(businessUrl, process.env.TRIXUS_DATABASE_POOL_MAX);
  if (
    !["postgres:", "postgresql:"].includes(controlUrl.protocol) ||
    controlUrl.hostname !== businessUrl.hostname ||
    controlUrl.port !== businessUrl.port ||
    controlUrl.pathname !== businessUrl.pathname ||
    (controlUrl.searchParams.get("schema") ?? "public") !== "public" ||
    !decodeURIComponent(controlUrl.username) ||
    !decodeURIComponent(businessUrl.username) ||
    decodeURIComponent(controlUrl.username) === decodeURIComponent(businessUrl.username)
  )
    throw Error("DEDICATED_OWNERSHIP_CREDENTIAL_REQUIRED");
  controlUrl.searchParams.set("connection_limit", "1");
  const db = new PrismaClient({ datasources: { db: { url: controlUrl.toString() } } });
  const ownership = new ProcessorOwnership(db, {
    ownerId,
    version,
    epoch: BigInt(rawEpoch),
    ttlSeconds,
  });
  let bootTask: Promise<T> | undefined;
  let app: T | undefined,
    timer: ReturnType<typeof setInterval> | undefined,
    heartbeat: Promise<void> | undefined,
    closing: Promise<void> | undefined;
  const close = () =>
    (closing ??= (async () => {
      if (timer) clearInterval(timer);
      await heartbeat?.catch(() => undefined);
      await ownership.drain().catch(() => undefined);
      // Never release ownership if a worker could still produce an external effect.
      try {
        if (bootTask) app = await bootTask;
        if (app) await app.close();
        await ownership.drain(true);
      } finally {
        await db.$disconnect();
        process.removeListener("SIGTERM", shutdown);
        process.removeListener("SIGINT", shutdown);
      }
    })());
  const shutdown = () =>
    void close().catch(() => {
      process.exitCode = 1;
    });
  try {
    await ownership.acquire(lanes);
    process.once("SIGTERM", shutdown);
    process.once("SIGINT", shutdown);
    timer = setInterval(
      () => {
        if (heartbeat || closing) return;
        heartbeat = ownership
          .renew()
          .catch(() => {
            process.exitCode = 1;
            // Queue close after this heartbeat settles, avoiding a self-await deadlock.
            queueMicrotask(
              () =>
                void close().catch(() => {
                  process.exitCode = 1;
                }),
            );
          })
          .finally(() => {
            heartbeat = undefined;
          });
      },
      Math.floor((ttlSeconds * 1000) / 3),
    );
    // A context-only worker (identity maintenance) has no HTTP server.
    // Ownership heartbeat keeps it alive until explicit drain.
    bootTask = Promise.resolve().then(boot);
    app = await bootTask;
    return { app, close, ownership };
  } catch (error) {
    if (timer) clearInterval(timer);
    if (app) await app.close();
    process.removeListener("SIGTERM", shutdown);
    process.removeListener("SIGINT", shutdown);
    // Bootstrap failure can contain side effects: keep acquired ownership blocked for reconciliation.
    await db.$disconnect();
    throw error;
  }
}
