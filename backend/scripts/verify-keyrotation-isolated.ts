import "reflect-metadata";
import assert from "node:assert/strict";
import { fork, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createRequire } from "node:module";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { hash } from "bcryptjs";
import { JwtService } from "@nestjs/jwt";
import { PrismaClient } from "../src/generated/prisma";
import { seedTenantRoles } from "../src/platform/tenant-role-seed";
import { ControlEntitlementsService } from "../src/control/control-entitlements.service";
import { CONTROL_FEATURE_KEYS, CONTROL_LIMIT_KEYS } from "../src/control/control-policy";
const load = createRequire(__filename);
function guarded() {
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/trixus_test_architecture");
}
async function worker() {
  guarded();
  const service = process.argv.includes("--public") ? "tickets" : "identity";
  const descriptor = load(resolve(__dirname, "../services.manifest.json")).services[service];
  if (service === "tickets")
    for (const name of [
      "JWT_SECRET",
      "JWT_REFRESH_SECRET",
      "TRIXUS_JWT_PRIVATE_KEY",
      "TRIXUS_REFRESH_KEY_RING",
    ])
      assert.equal(process.env[name], undefined);
  const base = resolve(__dirname, "../dist-services", service);
  const composition = load(resolve(base, descriptor.module))[descriptor.moduleExport];
  const { startServiceApplication } = load(
    resolve(base, "service-composition/http-application.js"),
  );
  const app = await startServiceApplication(composition, 0, descriptor.tokenRole, descriptor.http);
  process.send?.({ url: await app.getUrl() });
  process.on("message", (value) => {
    if (value === "close") void app.close().then(() => process.disconnect());
  });
}
async function main() {
  guarded();
  const db = new PrismaClient();
  const processes: ChildProcess[] = [];
  const checks: string[] = [];
  const slots = [
    "JWT_SECRET",
    "JWT_REFRESH_SECRET",
    "TRIXUS_JWT_PRIVATE_KEY",
    "TRIXUS_JWT_PUBLIC_KEY",
    "TRIXUS_JWT_PUBLIC_KEY_RING",
    "TRIXUS_JWT_ACTIVE_KID",
    "TRIXUS_REFRESH_KEY_RING",
    "TRIXUS_REFRESH_ACTIVE_KID",
    "TRIXUS_REFRESH_LEGACY_ACCEPT_UNTIL",
    "TRIXUS_JWT_LEGACY_RS_ACCEPT_UNTIL",
    "TRIXUS_JWT_LEGACY_HS_ISSUED_BEFORE",
    "TRIXUS_JWT_LEGACY_HS_ACCEPT_UNTIL",
  ];
  try {
    const [target] = await db.$queryRaw<
      Array<{ database: string; marker: string | null; server: string | null }>
    >`SELECT current_database() AS database, current_setting('trixus.architecture_disposable',true) AS marker, host(inet_server_addr()) AS server`;
    assert.equal(target.database, "trixus_test_architecture");
    assert.equal(target.server, "127.0.0.1");
    assert.match(process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN ?? "", /^[0-9a-f]{48}$/);
    assert.equal(target.marker, process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN);
    const suffix = randomUUID(),
      password = "Synthetic-keyrotation-only-2026";
    const actor = await db.user.create({
      data: {
        email: `key-admin-${suffix}@architecture.invalid`,
        name: "Synthetic platform fixture",
        passwordHash: "not-login",
        platformRole: "ADMIN",
      },
    });
    const user = await db.user.create({
      data: {
        email: `key-user-${suffix}@architecture.invalid`,
        name: "Synthetic tenant fixture",
        passwordHash: await hash(password, 10),
      },
    });
    const tenant = await db.tenant.create({
      data: { name: "Synthetic rotation", slug: "rotation-" + suffix },
    });
    const roles = await seedTenantRoles(db as never, tenant.id);
    await new ControlEntitlementsService(db as never).save(
      tenant.id,
      {
        expectedRevision: 0,
        mode: "legacy",
        reason: "Disposable key rotation fixture",
        features: Object.fromEntries(CONTROL_FEATURE_KEYS.map((key) => [key, key !== "chat"])),
        limits: Object.fromEntries(CONTROL_LIMIT_KEYS.map((key) => [key, 100])),
      },
      { userId: actor.id, platformRole: "ADMIN" } as never,
    );
    await db.tenantOnboarding.create({
      data: { tenantId: tenant.id, status: "COMPLETED", completedAt: new Date() },
    });
    const membership = await db.tenantMembership.create({
      data: { tenantId: tenant.id, userId: user.id, roleId: roles.tenant_admin.id },
    });
    const session = await db.authSession.create({
      data: {
        tenantId: tenant.id,
        membershipId: membership.id,
        userId: user.id,
        expiresAt: new Date(Date.now() + 7 * 86400000),
      },
    });
    const claims = {
      sub: user.id,
      tenantId: tenant.id,
      membershipId: membership.id,
      roleId: roles.tenant_admin.id,
      roleKey: "tenant_admin",
      platformRole: "USER",
      surface: "tenant",
      aud: "trixus-tenant",
      sid: session.id,
      iatMs: Date.now(),
    };
    const accessSecret = "synthetic-old-access-key-minimum-32-characters",
      refreshSecret = "synthetic-old-refresh-key-minimum-32-characters";
    const legacyAccess = await new JwtService().signAsync(
      { ...claims, typ: "access" },
      { secret: accessSecret, algorithm: "HS256", expiresIn: "15m" },
    );
    const legacyRefresh = await new JwtService().signAsync(
      { ...claims, typ: "refresh" },
      { secret: refreshSecret, algorithm: "HS256", expiresIn: "7d" },
    );
    function pair(kid: string) {
      const p = generateKeyPairSync("rsa", { modulusLength: 2048 });
      return {
        kid,
        publicKey: p.publicKey.export({ type: "spki", format: "pem" }).toString(),
        privateKey: p.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
      };
    }
    const a = pair("a"),
      b = pair("b");
    const publicRing = JSON.stringify({
      version: 1,
      keys: [
        { kid: a.kid, publicKey: a.publicKey },
        { kid: b.kid, publicKey: b.publicKey },
      ],
    });
    const before = Math.floor(Date.now() / 1000) * 1000 + 1000;
    const compatibility = {
      JWT_SECRET: accessSecret,
      JWT_REFRESH_SECRET: refreshSecret,
      TRIXUS_JWT_LEGACY_HS_ISSUED_BEFORE: new Date(before).toISOString(),
      TRIXUS_JWT_LEGACY_HS_ACCEPT_UNTIL: new Date(before + 900000).toISOString(),
      TRIXUS_REFRESH_LEGACY_ACCEPT_UNTIL: new Date(Date.now() + 7 * 86400000).toISOString(),
    };
    const refreshRing = JSON.stringify({
      version: 1,
      keys: [
        { kid: "r1", secret: "synthetic-refresh-key-one-minimum-32-characters" },
        { kid: "r2", secret: "synthetic-refresh-key-two-minimum-32-characters" },
      ],
    });
    async function launch(kind: "issuer" | "public", settings: Record<string, string>) {
      const env: NodeJS.ProcessEnv = { ...process.env };
      for (const slot of slots) delete env[slot];
      Object.assign(env, settings, {
        TRIXUS_JWT_ASYMMETRIC_ENABLED: "true",
        TRIXUS_AUTH_TOKEN_ROLE: kind === "issuer" ? "issuer" : "verifier",
        TRIXUS_REALTIME_ENABLED: kind === "public" ? "true" : "false",
        TRIXUS_REALTIME_REDIS_ADAPTER_ENABLED: kind === "public" ? "true" : "false",
        REDIS_URL: "redis://127.0.0.1:6379/0",
        TRIXUS_STORAGE_LOCAL_PATH: "/tmp/trixus-rotation-" + suffix,
        TRIXUS_MESSAGE_STORAGE_LOCAL_PATH: "/tmp/trixus-rotation-" + suffix,
      });
      const child = fork(__filename, ["--worker", ...(kind === "public" ? ["--public"] : [])], {
        env,
        stdio: ["ignore", "ignore", "inherit", "ipc"],
      });
      processes.push(child);
      const url = await Promise.race([
        once(child, "message").then(([v]) => (v as { url: string }).url),
        once(child, "exit").then(() => {
          throw new Error("Rotation child exited before readiness");
        }),
        new Promise<never>((_, reject) => {
          const timer = setTimeout(() => reject(new Error("Rotation child timeout")), 20000);
          timer.unref();
        }),
      ]);
      return { child, url };
    }
    async function close(child: ChildProcess) {
      if (child.exitCode !== null) return;
      const exited = once(child, "exit");
      if (child.connected) child.send("close");
      const [code] = await Promise.race([
        exited,
        new Promise<never>((_, reject) => {
          const timer = setTimeout(() => {
            child.kill("SIGKILL");
            reject(new Error("Rotation child did not close"));
          }, 5000);
          timer.unref();
        }),
      ]);
      assert.equal(code, 0);
    }
    async function get(url: string, path: string, token: string) {
      return fetch(url + "/api" + path, { headers: { Authorization: "Bearer " + token } });
    }
    async function post(url: string, path: string, body: unknown) {
      const response = await fetch(url + "/api" + path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      assert.equal(response.status, 201, await response.clone().text());
      return response.json() as Promise<Record<string, unknown>>;
    }
    const settingsA = {
      ...compatibility,
      TRIXUS_JWT_PUBLIC_KEY_RING: publicRing,
      TRIXUS_JWT_ACTIVE_KID: "a",
      TRIXUS_JWT_PRIVATE_KEY: a.privateKey,
      TRIXUS_REFRESH_KEY_RING: refreshRing,
      TRIXUS_REFRESH_ACTIVE_KID: "r1",
    };
    const issuerA = await launch("issuer", settingsA),
      publicAB = await launch("public", { TRIXUS_JWT_PUBLIC_KEY_RING: publicRing });
    assert.equal((await get(issuerA.url, "/auth/me", legacyAccess)).status, 200);
    assert.equal((await get(publicAB.url, "/tickets", legacyAccess)).status, 401);
    const freshA = await post(issuerA.url, "/auth/refresh", { refreshToken: legacyRefresh });
    assert.deepEqual(Object.keys(freshA), ["accessToken"]);
    assert.equal(typeof freshA.accessToken, "string");
    assert.equal((await get(publicAB.url, "/tickets", freshA.accessToken as string)).status, 200);
    const loginA = await post(issuerA.url, "/auth/login", {
      email: user.email,
      password,
      tenantSlug: tenant.slug,
    });
    const refreshA = loginA.refreshToken as string;
    assert.equal(typeof refreshA, "string");
    assert.equal(JSON.parse(Buffer.from(refreshA.split(".")[0], "base64url").toString()).kid, "r1");
    checks.push(
      "legacy HS admitted only on compatible issuer; legacy refresh returns only RS access; login emits kid-specific refresh and public consumer accepts RS",
    );
    await close(issuerA.child);
    const issuerB = await launch("issuer", {
      ...settingsA,
      TRIXUS_JWT_ACTIVE_KID: "b",
      TRIXUS_JWT_PRIVATE_KEY: b.privateKey,
      TRIXUS_REFRESH_ACTIVE_KID: "r2",
    });
    const freshB = await post(issuerB.url, "/auth/refresh", { refreshToken: refreshA });
    assert.deepEqual(Object.keys(freshB), ["accessToken"]);
    for (const token of [freshA.accessToken, freshB.accessToken])
      assert.equal((await get(publicAB.url, "/tickets", token as string)).status, 200);
    const { io } = load("socket.io-client");
    for (const token of [freshA.accessToken, freshB.accessToken]) {
      const socket = io(publicAB.url + "/realtime", {
        auth: { accessToken: token },
        transports: ["websocket"],
        reconnection: false,
        timeout: 5000,
      });
      try {
        const [context] = await Promise.race([
          once(socket, "realtime.ready"),
          once(socket, "realtime.auth_failed").then(() => {
            throw new Error("Rotation handshake rejected");
          }),
          new Promise<never>((_, reject) => {
            const timer = setTimeout(() => reject(new Error("Rotation handshake timeout")), 6000);
            timer.unref();
          }),
        ]);
        assert.equal(context.tenantId, tenant.id);
      } finally {
        socket.disconnect();
      }
    }
    checks.push(
      "A→B issuance with overlapping public keys works through real HTTP and realtime handshakes; original r1 refresh still works after r2 becomes active",
    );
    await close(publicAB.child);
    const publicB = await launch("public", {
      TRIXUS_JWT_PUBLIC_KEY_RING: JSON.stringify({
        version: 1,
        keys: [{ kid: b.kid, publicKey: b.publicKey }],
      }),
    });
    assert.equal((await get(publicB.url, "/tickets", freshA.accessToken as string)).status, 401);
    assert.equal((await get(publicB.url, "/tickets", freshB.accessToken as string)).status, 200);
    await close(issuerB.child);
    const returned = await launch("issuer", settingsA);
    assert.equal((await get(returned.url, "/auth/me", freshB.accessToken as string)).status, 200);
    const again = await post(returned.url, "/auth/refresh", { refreshToken: refreshA });
    assert.equal(typeof again.accessToken, "string");
    await db.authSession.update({ where: { id: session.id }, data: { revokedAt: new Date() } });
    assert.equal((await get(publicB.url, "/tickets", freshB.accessToken as string)).status, 200); // freshB belongs to the login session, not the legacy fixture session.
    assert.equal((await get(returned.url, "/auth/me", freshA.accessToken as string)).status, 401);
    checks.push(
      "withdrawing A rejects A only; compatible return keeps B valid and can issue A again; session revocation remains specific",
    );
    process.stdout.write(
      JSON.stringify({
        result: "KEY_ROTATION_HTTP_REALTIME_PASSED",
        checks,
        activation: false,
        limitation:
          "synthetic admin DB credential; no live routing/key rollout or deferred P1 correction",
      }) + "\n",
    );
    for (const child of processes) await close(child);
  } finally {
    for (const child of processes) {
      if (child.exitCode === null) {
        if (child.connected) child.send("close");
        const timer = setTimeout(() => child.kill("SIGKILL"), 5000);
        timer.unref();
        await once(child, "exit");
        clearTimeout(timer);
      }
    }
    await db.$disconnect();
  }
}
void (process.argv.includes("--worker") ? worker() : main()).catch((error) => {
  process.stderr.write(String(error.stack ?? error) + "\n");
  process.exitCode = 1;
});
