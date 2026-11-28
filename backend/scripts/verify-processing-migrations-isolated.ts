import "reflect-metadata";
import assert from "node:assert/strict";
import { fork, spawn } from "node:child_process";
import { randomBytes, createHash } from "node:crypto";
import { once } from "node:events";
import { resolve } from "node:path";
import { PrismaClient } from "../src/generated/prisma";
import { withMigrationExecutorLock } from "./migration-executor-lock.mjs";
import { reconcileMigrationExecutor } from "./reconcile-migration-executor.mjs";
function guard() {
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/trixus_test_architecture");
}
async function child() {
  guard();
  process.on("message", () => undefined);
  const db = new PrismaClient();
  await withMigrationExecutorLock(db, async () => {
    process.send?.({ held: true });
    await new Promise(() => undefined);
  });
}
async function main() {
  guard();
  const db = new PrismaClient();
  let childProcess: ReturnType<typeof fork> | undefined;
  try {
    const [marker] = await db.$queryRaw<
      Array<{ marker: string }>
    >`SELECT current_setting('trixus.architecture_disposable',true) marker`;
    assert.equal(marker.marker, process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN);
    const suffix = randomBytes(6).toString("hex"),
      role = "trixus_release_proof_" + suffix,
      password = randomBytes(24).toString("hex");
    await db.$executeRawUnsafe(
      `CREATE ROLE "${role}" LOGIN SUPERUSER NOINHERIT PASSWORD '${password}'`,
    );
    const url = new URL(process.env.DATABASE_URL!);
    url.username = role;
    url.password = password;
    childProcess = fork(__filename, ["--hold"], {
      env: { ...process.env, DATABASE_URL: url.toString() },
      stdio: ["ignore", "ignore", "inherit", "ipc"],
    });
    const childExit = once(childProcess, "exit");
    const [ready] = await once(childProcess, "message");
    assert.deepEqual(ready, { held: true });
    const runWrapper = (args: string[]) =>
      new Promise<{ code: number | null; output: string }>((done, reject) => {
        const cp = spawn(
          process.execPath,
          [resolve(__dirname, "migrate-deploy-safe.mjs"), ...args],
          { env: process.env, stdio: ["ignore", "pipe", "pipe"] },
        );
        let output = "";
        cp.stdout.on("data", (b) => (output += b.toString()));
        cp.stderr.on("data", (b) => (output += b.toString()));
        cp.once("error", reject);
        cp.once("close", (code) => done({ code, output }));
      });
    const [activeGuard] = await db.$queryRawUnsafe<
      Array<{ holderId: string; executorRole: string }>
    >("SELECT * FROM release_execution_guard WHERE id='single-release'");
    assert.equal(activeGuard.executorRole, role);
    const wrong = "trixus_release_wrong_" + suffix;
    await db.$executeRawUnsafe(`CREATE ROLE "${wrong}" NOLOGIN NOINHERIT`);
    await assert.rejects(
      reconcileMigrationExecutor(db, {
        expectedHolder: activeGuard.holderId,
        retiredRoles: [wrong],
        receiptSha256: "d".repeat(64),
      }),
      /CREDENTIAL_PROOF_REQUIRED/,
    );
    const collision = await runWrapper([]);
    assert.equal(collision.code, 1);
    assert.match(collision.output, /MIGRATION_EXECUTOR_BUSY/);
    assert.equal(childProcess.exitCode, null);
    childProcess.kill("SIGKILL");
    await childExit;
    const afterCrash = await runWrapper([]);
    assert.equal(afterCrash.code, 1);
    assert.match(afterCrash.output, /MIGRATION_EXECUTOR_BUSY/);
    await db.$executeRawUnsafe(`ALTER ROLE "${role}" NOLOGIN`);
    const [held] = await db.$queryRawUnsafe<Array<{ holderId: string }>>(
      "SELECT * FROM release_execution_guard WHERE id='single-release'",
    );
    const receipt = createHash("sha256")
      .update(JSON.stringify({ retiredRole: role, processStopped: true, holder: held.holderId }))
      .digest("hex");
    await reconcileMigrationExecutor(db, {
      expectedHolder: held.holderId,
      retiredRoles: [role],
      receiptSha256: receipt,
    });
    const healthy = await runWrapper(["--preflight-only"]);
    assert.equal(healthy.code, 0, healthy.output);
    assert.match(healthy.output, /PREFLIGHT_OK/);
    const name = "20261105010000_processor_ownership_and_receipts";
    const [migration] = await db.$queryRawUnsafe<Array<{ checksum: string }>>(
      "SELECT checksum FROM _prisma_migrations WHERE migration_name=$1 AND finished_at IS NOT NULL",
      name,
    );
    assert.ok(migration);
    await db.$executeRawUnsafe(
      "UPDATE _prisma_migrations SET checksum=$1 WHERE migration_name=$2",
      "f".repeat(64),
      name,
    );
    try {
      const rejected = await runWrapper(["--preflight-only"]);
      assert.equal(rejected.code, 1);
      assert.match(rejected.output, /CHECKSUM/);
    } finally {
      await db.$executeRawUnsafe(
        "UPDATE _prisma_migrations SET checksum=$1 WHERE migration_name=$2",
        migration.checksum,
        name,
      );
    }
    assert.equal((await runWrapper(["--preflight-only"])).code, 0);
    process.stdout.write(
      JSON.stringify({
        realReleaseProcesses: true,
        concurrentExecutorDenied: true,
        killedExecutorRemainsHeld: true,
        credentialRetirementAndAuditedRecovery: true,
        fullHistoryChecksumDriftRejected: true,
        readOnlyPreflight: true,
      }) + "\n",
    );
  } finally {
    if (childProcess?.connected) childProcess.kill("SIGKILL");
    await db.$disconnect();
  }
}
if (process.argv.includes("--hold"))
  void child().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
else
  void main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
