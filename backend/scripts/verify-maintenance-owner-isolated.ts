import "reflect-metadata";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PrismaClient } from "../src/generated/prisma";
import { IdentitySessionCleanupWorker } from "../src/auth/identity-session-cleanup.worker";
import { AuthSessionCleanupService } from "../src/auth/auth-session-cleanup.service";
import {
  identityMaintenanceProfileStatements,
  assertIdentityMaintenanceSchema,
} from "../../scripts/architecture/identity-maintenance-db-profile.mjs";
import { identityProfileStatements } from "../../scripts/architecture/identity-db-profile.mjs";
async function main() {
  const url = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/trixus_test_architecture");
  const db = new PrismaClient();
  const clients: PrismaClient[] = [];
  const children: ChildProcess[] = [];
  const checks: string[] = [];
  try {
    const [marker] = await db.$queryRaw<
      Array<{ value: string }>
    >`SELECT current_setting('trixus.architecture_disposable',true) AS value`;
    assert.match(marker.value, /^[a-f0-9]{48}$/);
    assert.equal(marker.value, process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN);
    assertIdentityMaintenanceSchema(
      readFileSync(resolve(__dirname, "../prisma/schema.prisma"), "utf8"),
    );
    const role = "trixus_identity_maintenance_" + randomBytes(6).toString("hex"),
      password = randomBytes(32).toString("hex");
    await db.$executeRawUnsafe(
      `CREATE ROLE "${role}" LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '${password}'`,
    );
    const statements = identityMaintenanceProfileStatements({
      role,
      database: "trixus_test_architecture",
      acknowledgeMaintenanceAuthority: true,
    });
    const apply = () =>
      db.$transaction(async (tx) => {
        for (const sql of statements) await tx.$executeRawUnsafe(sql);
      });
    await assert.rejects(apply(), /CREATE\/TEMP/);
    await db.$executeRaw`REVOKE TEMP ON DATABASE trixus_test_architecture FROM PUBLIC`;
    await apply();
    await apply();
    const runtimeUrl = new URL(url);
    runtimeUrl.username = role;
    runtimeUrl.password = password;
    runtimeUrl.searchParams.set("application_name", "maintenance-role-proof");
    const runtime = new PrismaClient({ datasourceUrl: runtimeUrl.toString() });
    clients.push(runtime);
    const denied = (e: unknown) => (e as { meta?: { code?: string } }).meta?.code === "42501";
    const negatives = [
      "SELECT * FROM users",
      "SELECT * FROM auth_sessions",
      'SELECT "userId" FROM auth_sessions',
      'SELECT "portalAccessId" FROM auth_sessions',
      'UPDATE auth_sessions SET "revokedAt"=now() WHERE false',
      "INSERT INTO auth_sessions(id) VALUES ('forbidden')",
      "SELECT * FROM platform_settings",
      "SELECT * FROM impersonation_sessions",
      "SELECT * FROM customer_portal_accesses",
      "SELECT * FROM tenants",
      "TRUNCATE auth_sessions",
      "CREATE TABLE forbidden_identity_maintenance(id int)",
      "CREATE TEMP TABLE forbidden_identity_maintenance(id int)",
      "CREATE SCHEMA forbidden_identity_maintenance",
      "ALTER TABLE auth_sessions ADD COLUMN forbidden_identity_maintenance int",
      "CREATE ROLE forbidden_identity_maintenance",
      "SET ROLE postgres",
    ];
    for (const sql of negatives) await assert.rejects(runtime.$queryRawUnsafe(sql), denied, sql);
    const user = await db.user.create({
      data: {
        email: `cleanup-${randomUUID()}@architecture.invalid`,
        name: "Maintenance fixture",
        passwordHash: "not-login",
      },
    });
    const active = await db.authSession.create({
      data: { userId: user.id, expiresAt: new Date(Date.now() + 900_000) },
    });
    await runtime.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SAVEPOINT residual_probe");
      assert.equal(await tx.$executeRaw`DELETE FROM auth_sessions WHERE id=${active.id}`, 1);
      await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT residual_probe");
    });
    assert.equal(await db.authSession.count({ where: { id: active.id } }), 1);
    checks.push(
      "minimal profile: three retention columns and DELETE only; forbidden reads/writes/DDL denied; direct active-session DELETE remains explicit residual, rolled back in proof",
    );
    async function expired() {
      return db.authSession.create({
        data: { userId: user.id, expiresAt: new Date(Date.now() - 10_000) },
      });
    }
    let release!: () => void;
    async function blockDeletion(id: string) {
      await db.$executeRawUnsafe(
        `CREATE FUNCTION maintenance_proof_barrier() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF OLD.id = '${id}' THEN PERFORM pg_advisory_xact_lock(86349301); END IF; RETURN OLD; END $$`,
      );
      await db.$executeRawUnsafe(
        "CREATE TRIGGER maintenance_proof_barrier BEFORE DELETE ON auth_sessions FOR EACH ROW EXECUTE FUNCTION maintenance_proof_barrier()",
      );
      let ready!: () => void;
      const held = new Promise<void>((r) => {
          ready = r;
        }),
        gate = new Promise<void>((r) => {
          release = r;
        });
      const holder = db.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(86349301)`;
          ready();
          await gate;
        },
        { timeout: 20000 },
      );
      await held;
      return async () => {
        release();
        await holder;
        await db.$executeRawUnsafe("DROP TRIGGER maintenance_proof_barrier ON auth_sessions");
        await db.$executeRawUnsafe("DROP FUNCTION maintenance_proof_barrier()");
      };
    }
    async function waitBlocked() {
      for (let i = 0; i < 200; i++) {
        const [r] = await db.$queryRaw<
          Array<{ n: bigint }>
        >`SELECT count(*)::bigint AS n FROM pg_stat_activity WHERE usename=${role} AND wait_event='advisory'`;
        if (r.n > 0n) return;
        await delay(15);
      }
      throw new Error("Maintenance did not reach real SQL barrier");
    }
    const target = await expired(),
      unblock = await blockDeletion(target.id);
    const a = new IdentitySessionCleanupWorker(runtime as never, () => true),
      b = new IdentitySessionCleanupWorker(runtime as never, () => true);
    const pending = a.prune();
    await waitBlocked();
    assert.equal(await b.prune(), 0);
    assert.equal(await db.authSession.count({ where: { id: target.id } }), 1);
    let drained = false;
    const drain = a.onModuleDestroy().then(() => {
      drained = true;
    });
    await delay(50);
    assert.equal(drained, false);
    assert.equal(await a.prune(), 0);
    await unblock();
    assert.equal(await pending, 1);
    await drain;
    assert.equal(drained, true);
    assert.equal(await db.authSession.count({ where: { id: active.id } }), 1);
    checks.push(
      "two live workers: exactly one prune in progress under real transaction lock; local shutdown refuses new work and waits for pending transaction",
    );
    // A stale version ignores the cooperative lock: the credential boundary must reject its exact SQL.
    const oldRole = "trixus_identity_runtime_" + randomBytes(6).toString("hex");
    await db.$executeRawUnsafe(
      `CREATE ROLE "${oldRole}" LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '${password}'`,
    );
    const oldSql = identityProfileStatements({
      role: oldRole,
      database: "trixus_test_architecture",
      acknowledgeIdentityAuthority: true,
    });
    await db.$transaction(async (tx) => {
      for (const sql of oldSql) await tx.$executeRawUnsafe(sql);
    });
    const oldUrl = new URL(runtimeUrl);
    oldUrl.username = oldRole;
    const old = new PrismaClient({ datasourceUrl: oldUrl.toString() });
    clients.push(old);
    await db.$executeRawUnsafe(`GRANT DELETE ON auth_sessions TO "${oldRole}"`);
    await assert.rejects(
      db.$transaction(async (tx) => {
        for (const sql of oldSql) await tx.$executeRawUnsafe(sql);
      }),
      /unexpected relation/,
    );
    await expired();
    // A version that ignores the lock really can bypass it while it retains DELETE.
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('trixus.identity.session-cleanup.v1'))`;
      assert.equal(await new AuthSessionCleanupService(old as never).prune(), 1);
    });
    await db.$executeRawUnsafe(`REVOKE DELETE ON auth_sessions FROM "${oldRole}"`);
    await assert.rejects(new AuthSessionCleanupService(old as never).prune(), denied);
    checks.push(
      "exact legacy DELETE denied with identity credential regardless of local owner flag; credential withdrawal/drain is required for uncooperative old versions",
    );
    const entry = resolve(
      __dirname,
      "../dist-services/identity-maintenance/service-composition/identity-maintenance.main.js",
    );
    function start(tag: string) {
      const childUrl = new URL(runtimeUrl);
      childUrl.searchParams.set("application_name", tag);
      const env = {
        ...process.env,
        DATABASE_URL: childUrl.toString(),
        TRIXUS_SESSION_CLEANUP_OWNER: "identity-worker",
      };
      for (const k of Object.keys(env))
        if (
          k.startsWith("JWT_") ||
          k.startsWith("TRIXUS_JWT_") ||
          k.startsWith("TRIXUS_REFRESH_") ||
          k === "TRIXUS_TEST_DATABASE_URL"
        )
          delete env[k];
      const child = spawn(process.execPath, [entry], {
        env,
        stdio: ["ignore", "ignore", "ignore"],
      });
      children.push(child);
      return child;
    }
    async function finished(
      child: ChildProcess,
      signal: "SIGTERM" | "SIGINT",
      blocked?: () => Promise<void>,
    ) {
      const exit = once(child, "exit");
      child.kill(signal);
      if (blocked) {
        await delay(80);
        assert.equal(child.signalCode, null);
        assert.equal(child.exitCode, null);
        await blocked();
      }
      const [code, sig] = await Promise.race([
        exit,
        delay(5000).then(() => {
          throw new Error("Shutdown timeout");
        }),
      ]);
      assert.equal(code, null);
      assert.equal(sig, signal);
    }
    const idleExpired = await expired(),
      idle = start("maintenance-idle-proof");
    for (
      let i = 0;
      i < 200 && (await db.authSession.count({ where: { id: idleExpired.id } }));
      i++
    ) {
      assert.equal(idle.exitCode, null);
      await delay(15);
    }
    assert.equal(await db.authSession.count({ where: { id: idleExpired.id } }), 0);
    await delay(500);
    assert.equal(idle.exitCode, null);
    await finished(idle, "SIGTERM");
    for (const signal of ["SIGTERM", "SIGINT"] as const) {
      const row = await expired(),
        unlock = await blockDeletion(row.id),
        child = start("maintenance-drain-" + signal);
      await waitBlocked();
      if (signal === "SIGTERM") {
        const contender = start("maintenance-contender-proof");
        await delay(500);
        const [connected] = await db.$queryRaw<
          Array<{ n: bigint }>
        >`SELECT count(*)::bigint AS n FROM pg_stat_activity WHERE application_name='maintenance-contender-proof'`;
        assert.ok(connected.n > 0n);
        assert.equal(contender.exitCode, null);
        assert.equal(await db.authSession.count({ where: { id: row.id } }), 1);
        await finished(contender, "SIGTERM");
      }
      await finished(child, signal, unlock);
      assert.equal(await db.authSession.count({ where: { id: row.id } }), 0);
    }
    const [connections] = await db.$queryRaw<
      Array<{ n: bigint }>
    >`SELECT count(*)::bigint AS n FROM pg_stat_activity WHERE application_name LIKE 'maintenance-%-proof' OR application_name LIKE 'maintenance-drain-%'`; // Runtime client remains intentionally connected until finally.
    const [childConnections] = await db.$queryRaw<
      Array<{ n: bigint }>
    >`SELECT count(*)::bigint AS n FROM pg_stat_activity WHERE application_name='maintenance-idle-proof' OR application_name LIKE 'maintenance-drain-%'`;
    assert.equal(childConnections.n, 0n);
    assert.equal(await db.authSession.count({ where: { id: active.id } }), 1);
    checks.push(
      "compiled dedicated process with minimal credential, no private/refresh key, HTTP or IPC: initial prune, idle alive, SIGTERM/SIGINT drain a blocked transaction and release child DB connections",
    );
    console.log(
      JSON.stringify({
        result: "MAINTENANCE_OWNER_ISOLATED_PASSED",
        negativeSqlStatements: negatives.length,
        twoWorkersSerialized: true,
        twoCompiledProcessesContended: true,
        oldDeleteWithdrawnOnConnectedCredential: true,
        legacyCredentialDenied: true,
        activeSessionPreserved: true,
        activeSessionDeleteResidual: true,
        permanentIdleLeadershipClaimed: false,
        currentEnvironmentsChanged: false,
        checks,
      }),
    );
  } finally {
    for (const c of children)
      if (c.exitCode === null && c.signalCode === null) {
        c.kill("SIGKILL");
        await once(c, "exit");
      }
    for (const c of clients) await c.$disconnect();
    await db.$disconnect();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
