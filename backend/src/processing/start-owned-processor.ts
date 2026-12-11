import { Prisma, PrismaClient } from "../generated/prisma";
import { ProcessorOwnership } from "./processor-ownership";
import { assertRuntimePoolBudget } from "./runtime-pool-budget";
import { OwnershipAdmission } from "./ownership-admission";
import { performance } from "node:perf_hooks";
/** Strict prepared entry. A stale lease blocks replacement until actual drain/retirement. */
export async function startOwnedProcessor<T extends { close(): Promise<void> }>(
  lanes: readonly string[],
  boot: (admission: OwnershipAdmission) => Promise<T>,
  clock: () => number = () => performance.now(),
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
  const admission = new OwnershipAdmission(clock, ttlSeconds * 1000, Math.floor(ttlSeconds * 200));
  let bootTask: Promise<T> | undefined;
  let app: T | undefined,
    timer: ReturnType<typeof setInterval> | undefined,
    heartbeat: Promise<void> | undefined,
    closing: Promise<void> | undefined;
  const close = () =>
    (closing ??= (async () => {
      // Close admission synchronously, before waiting for database/worker drain.
      admission.block("CLOSED");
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
    const acquisition = admission.beginAcquisition();
    await ownership.acquire(lanes);
    if (!admission.confirm(acquisition)) throw Error("PROCESSOR_ADMISSION_BLOCKED");
    process.once("SIGTERM", shutdown);
    process.once("SIGINT", shutdown);
    timer = setInterval(
      () => {
        if (closing) return;
        // Observe expiry even while renewal is pending. Detection waits until this tick;
        // shutdown still awaits the heartbeat and actual drain before releasing ownership.
        if (!admission.canStartWork()) {
          process.exitCode = 1;
          shutdown();
          return;
        }
        if (heartbeat) return;
        let renewal: ReturnType<OwnershipAdmission["beginRenewal"]>;
        try {
          renewal = admission.beginRenewal();
        } catch {
          process.exitCode = 1;
          shutdown();
          return;
        }
        heartbeat = ownership
          .renew()
          .then(() => {
            if (closing) return;
            if (!admission.confirm(renewal)) throw Error("PROCESSOR_OWNERSHIP_LOST");
          })
          .catch((error: unknown) => {
            admission.block(
              error instanceof Error && error.message === "PROCESSOR_OWNERSHIP_LOST"
                ? "OWNERSHIP_LOST"
                : "CLOSED",
            );
            // Diagnose the failure without logging credentials, SQL, payloads or owner identifiers.
            const code =
              error instanceof Prisma.PrismaClientKnownRequestError
                ? error.code
                : error instanceof Prisma.PrismaClientInitializationError
                  ? error.errorCode
                  : undefined;
            try {
              console.error(
                JSON.stringify({
                  event: "processor.renew.failed",
                  reason:
                    error instanceof Error && error.message === "PROCESSOR_OWNERSHIP_LOST"
                      ? "OWNERSHIP_LOST"
                      : "RENEWAL_FAILED",
                  ...(typeof code === "string" && /^P[0-9]{4}$/.test(code)
                    ? { prismaCode: code }
                    : {}),
                }),
              );
            } catch {
              /* Diagnostic failure must not prevent conservative shutdown. */
            }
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
    bootTask = Promise.resolve().then(() => boot(admission));
    app = await bootTask;
    if (closing || !admission.canStartWork()) {
      await close();
      throw Error("PROCESSOR_CLOSED_DURING_BOOT");
    }
    return { app, close, ownership, admission };
  } catch (error) {
    admission.block("CLOSED");
    if (closing) {
      await closing.catch(() => undefined);
      throw error;
    }
    if (timer) clearInterval(timer);
    if (app) await app.close();
    process.removeListener("SIGTERM", shutdown);
    process.removeListener("SIGINT", shutdown);
    // Bootstrap failure can contain side effects: keep acquired ownership blocked for reconciliation.
    await db.$disconnect();
    throw error;
  }
}
