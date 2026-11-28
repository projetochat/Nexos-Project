import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { resolve } from "node:path";
import { PrismaClient } from "../src/generated/prisma";

async function main() {
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  const u = new URL(process.env.DATABASE_URL!);
  assert.equal(u.hostname, "127.0.0.1");
  assert.equal(u.pathname, "/trixus_test_architecture");
  const db = new PrismaClient();
  let child: ChildProcess | undefined;
  try {
    const [target] = await db.$queryRaw<
      Array<{ database: string; marker: string | null; server: string | null }>
    >`SELECT current_database() AS database,current_setting('trixus.architecture_disposable',true) AS marker,host(inet_server_addr()) AS server`;
    assert.equal(target.database, "trixus_test_architecture");
    assert.equal(target.server, "127.0.0.1");
    assert.match(process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN ?? "", /^[0-9a-f]{48}$/);
    assert.equal(target.marker, process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN);
    const user = await db.user.create({
      data: {
        email: `maintenance-lifecycle-${randomUUID()}@architecture.invalid`,
        name: "Synthetic maintenance lifecycle",
        passwordHash: "not-login",
      },
    });
    const expired = await db.authSession.create({
      data: { userId: user.id, expiresAt: new Date(Date.now() - 10000) },
    });
    const active = await db.authSession.create({
      data: { userId: user.id, expiresAt: new Date(Date.now() + 900000) },
    });
    const applicationName = "trixus-maintenance-" + randomUUID().slice(0, 8);
    const workerDatabase = new URL(process.env.DATABASE_URL!);
    workerDatabase.searchParams.set("application_name", applicationName);
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      TRIXUS_SESSION_CLEANUP_OWNER: "identity-worker",
      DATABASE_URL: workerDatabase.toString(),
    };
    for (const name of [
      "JWT_SECRET",
      "JWT_REFRESH_SECRET",
      "TRIXUS_JWT_PRIVATE_KEY",
      "TRIXUS_REFRESH_KEY_RING",
    ])
      delete env[name];
    const entry = resolve(
      __dirname,
      "../dist-services/identity-maintenance/service-composition/identity-maintenance.main.js",
    );
    child = spawn(process.execPath, [entry], { env, stdio: ["ignore", "ignore", "inherit"] });
    let exited = false;
    child.once("exit", () => {
      exited = true;
    });
    for (
      let attempt = 0;
      attempt < 100 && (await db.authSession.count({ where: { id: expired.id } }));
      attempt++
    ) {
      assert.equal(exited, false, "Headless maintenance exited before first prune");
      await delay(25);
    }
    assert.equal(await db.authSession.count({ where: { id: expired.id } }), 0);
    await delay(1500);
    assert.equal(
      exited,
      false,
      "Headless maintenance must remain alive between hourly runs without HTTP or IPC",
    );
    assert.equal(await db.authSession.count({ where: { id: active.id } }), 1);
    const connected = await db.$queryRaw<
      Array<{ count: bigint }>
    >`SELECT count(*)::bigint AS count FROM pg_stat_activity WHERE application_name=${applicationName}`;
    assert.ok(connected[0].count > 0n);
    const finished = once(child, "exit");
    child.kill("SIGTERM");
    const [code, signal] = await Promise.race([
      finished,
      delay(5000).then(() => {
        throw new Error("Maintenance SIGTERM timeout");
      }),
    ]);
    assert.equal(code, null);
    assert.equal(signal, "SIGTERM");
    const remaining = await db.$queryRaw<
      Array<{ count: bigint }>
    >`SELECT count(*)::bigint AS count FROM pg_stat_activity WHERE application_name=${applicationName}`;
    assert.equal(remaining[0].count, 0n);
    const wrong = spawn(process.execPath, [entry], {
      env: { ...env, TRIXUS_SESSION_CLEANUP_OWNER: "monolith" },
      stdio: ["ignore", "ignore", "ignore"],
    });
    const [wrongCode] = await once(wrong, "exit");
    assert.equal(wrongCode, 1);
    process.stdout.write(
      JSON.stringify({
        result: "MAINTENANCE_STANDALONE_LIFECYCLE_PASSED",
        withoutHttpOrIpc: true,
        initialPrune: true,
        activePreserved: true,
        idleStillRunning: true,
        sigtermSignal: "SIGTERM",
        databaseConnectionsReleased: true,
        wrongOwnerRejected: true,
        currentEnvironmentsChanged: false,
        limitation:
          "Synthetic admin DB credential; no old-version fencing or operational owner transfer",
      }) + "\n",
    );
  } finally {
    if (child?.exitCode === null && child.signalCode === null) {
      child.kill("SIGKILL");
      await once(child, "exit");
    }
    await db.$disconnect();
  }
}
void main().catch((e) => {
  process.stderr.write(String(e.stack ?? e) + "\n");
  process.exitCode = 1;
});
