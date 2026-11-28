import "reflect-metadata";
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { PrismaClient } from "../src/generated/prisma";
import { provisionProcessor } from "../src/processing/ownership-operator";
function guard() {
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  const u = new URL(process.env.DATABASE_URL!);
  assert.equal(u.hostname, "127.0.0.1");
  assert.equal(u.pathname, "/trixus_test_architecture");
}
async function legacy() {
  guard();
  const Old = createRequire(__filename)(
      resolve(__dirname, "../l08-nminusone-chat/generated/prisma"),
    ).PrismaClient,
    db = new Old();
  const [backend] = await db.$queryRawUnsafe("SELECT pg_backend_pid() AS pid");
  process.on("message", async (message) => {
    if (message !== "effect") return;
    try {
      await db.$executeRawUnsafe(
        `INSERT INTO "${process.env.PROOF_TABLE}"(id) VALUES($1)`,
        randomUUID(),
      );
      process.send?.({ effect: true });
    } catch {
      process.send?.({ effect: false });
    } finally {
      await db.$disconnect();
      process.disconnect();
    }
  });
  process.send?.({ ready: true, pid: backend.pid });
}
async function main() {
  guard();
  const db = new PrismaClient();
  let child: ReturnType<typeof fork> | undefined;
  const suffix = randomBytes(6).toString("hex"),
    table = "processing_effect_" + suffix,
    role = "trixus_legacy_effect_" + suffix,
    password = randomBytes(24).toString("hex");
  try {
    const [marker] = await db.$queryRaw<
      Array<{ marker: string }>
    >`SELECT current_setting('trixus.architecture_disposable',true) marker`;
    assert.equal(marker.marker, process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN);
    await db.$executeRawUnsafe(`CREATE TABLE "${table}"(id text PRIMARY KEY)`);
    await db.$executeRawUnsafe(`CREATE ROLE "${role}" LOGIN NOINHERIT PASSWORD '${password}'`);
    await db.$executeRawUnsafe(`GRANT USAGE ON SCHEMA public TO "${role}"`);
    await db.$executeRawUnsafe(`GRANT INSERT ON "${table}" TO "${role}"`);
    const url = new URL(process.env.DATABASE_URL!);
    url.username = role;
    url.password = password;
    child = fork(__filename, ["--legacy"], {
      env: { ...process.env, DATABASE_URL: url.toString(), PROOF_TABLE: table },
      stdio: ["ignore", "ignore", "inherit", "ipc"],
    });
    const exited = once(child, "exit");
    const [ready] = (await once(child, "message")) as [{ ready: boolean; pid: number }];
    assert.equal(ready.ready, true);
    const input = {
      lane: "retirement." + suffix,
      ownerId: "new-owner",
      epoch: 1n,
      sqlRole: "trixus_processor_owner_retirement_" + suffix,
      versions: ["N"],
      retiredRoles: [role],
      retirementReceipt: createHash("sha256")
        .update(JSON.stringify({ oldRole: role, pid: ready.pid, externalAttempts: 0 }))
        .digest("hex"),
    };
    await assert.rejects(provisionProcessor(db, input), /OLD_CREDENTIAL_STILL_ACTIVE/);
    await db.$executeRawUnsafe(`ALTER ROLE "${role}" NOLOGIN`);
    await assert.rejects(provisionProcessor(db, input), /OLD_CREDENTIAL_STILL_ACTIVE/);
    const [activity] = await db.$queryRawUnsafe<Array<{ usename: string }>>(
      "SELECT usename FROM pg_stat_activity WHERE pid=$1",
      ready.pid,
    );
    assert.equal(activity.usename, role);
    await db.$queryRawUnsafe("SELECT pg_terminate_backend($1::integer) AS terminated", ready.pid);
    const denied = once(child, "message");
    child.send("effect");
    assert.deepEqual((await denied)[0], { effect: false });
    await exited;
    await provisionProcessor(db, input);
    const [effect] = await db.$queryRawUnsafe<Array<{ n: bigint }>>(
      `SELECT count(*) n FROM "${table}"`,
    );
    assert.equal(effect.n, 0n);
    console.log(
      JSON.stringify({
        actualL07ClientProcess: true,
        oldIgnoresOwnershipProtocol: true,
        activeCredentialBlocksAdmission: true,
        noLoginAloneInsufficient: true,
        existingConnectionTerminated: true,
        oldWriteDenied: true,
        auditedNewAdmission: true,
      }),
    );
  } finally {
    if (child?.connected) child.kill("SIGKILL");
    await db.$executeRawUnsafe(`DROP TABLE IF EXISTS "${table}"`);
    await db.$disconnect();
  }
}
if (process.argv.includes("--legacy"))
  void legacy().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
else
  void main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
