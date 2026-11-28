import "reflect-metadata";
import assert from "node:assert/strict";
import { fork, type ChildProcess } from "node:child_process";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { once } from "node:events";
import { hash } from "bcryptjs";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { PrismaClient } from "../src/generated/prisma";
import { startServiceApplication } from "../src/service-composition/http-application";
import { IdentityModule } from "../src/service-composition/identity.module";
import { SubscriptionsModule } from "../src/subscriptions/subscriptions.module";
import { ControlModule } from "../src/control/control.module";
import { ControlEntitlementsService } from "../src/control/control-entitlements.service";
import { CONTROL_FEATURE_KEYS, CONTROL_LIMIT_KEYS } from "../src/control/control-policy";
import { seedTenantRoles } from "../src/platform/tenant-role-seed";
import { AuthService } from "../src/auth/auth.service";
import { TokenCodec } from "../src/auth/token-codec";
import { RealtimeAuthService } from "../src/realtime/realtime-auth.service";
import type { JwtPayload } from "../src/auth/auth.types";

function assertDisposable() {
  const url = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/trixus_test_architecture");
}

async function child() {
  assertDisposable();
  assert.equal(process.env.JWT_SECRET, undefined);
  assert.equal(process.env.JWT_REFRESH_SECRET, undefined);
  assert.equal(process.env.TRIXUS_JWT_PRIVATE_KEY, undefined);
  const app = await startServiceApplication(
    process.argv[3] === "control" ? ControlModule : SubscriptionsModule,
    0,
    "verifier",
  );
  // Even an accidental call through the shared provider cannot issue/refresh.
  const auth = app.get(AuthService);
  await assert.rejects(auth.verifyToken("synthetic", "JWT_REFRESH_SECRET"), /restricted/);
  await assert.rejects(
    new TokenCodec(new JwtService(), app.get(ConfigService)).sign(
      {} as JwtPayload,
      "JWT_SECRET",
      "15m",
    ),
    /restricted/,
  );
  process.send?.({ url: await app.getUrl(), publicOnly: true });
  process.on("message", (message) => {
    if (message === "close") void app.close().then(() => process.disconnect());
  });
}

async function main() {
  assertDisposable();
  const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
  process.env.TRIXUS_JWT_ASYMMETRIC_ENABLED = "true";
  process.env.TRIXUS_AUTH_TOKEN_ROLE = "issuer";
  process.env.TRIXUS_JWT_PUBLIC_KEY = keys.publicKey
    .export({ type: "spki", format: "pem" })
    .toString();
  process.env.TRIXUS_JWT_PRIVATE_KEY = keys.privateKey
    .export({ type: "pkcs8", format: "pem" })
    .toString();
  delete process.env.JWT_SECRET;
  const db = new PrismaClient();
  const children: ChildProcess[] = [];
  let identity: Awaited<ReturnType<typeof startServiceApplication>> | undefined;
  const checks: string[] = [];
  try {
    const suffix = randomUUID(),
      password = "Architecture-Only-2026";
    const tenant = await db.tenant.create({ data: { name: "RSA proof", slug: `rsa-${suffix}` } });
    const user = await db.user.create({
      data: {
        email: `rsa-${suffix}@architecture.invalid`,
        name: "RSA proof",
        passwordHash: await hash(password, 10),
        platformRole: "ADMIN",
      },
    });
    const roles = await seedTenantRoles(db as never, tenant.id);
    await db.tenantMembership.create({
      data: { tenantId: tenant.id, userId: user.id, roleId: roles.tenant_admin.id },
    });
    await new ControlEntitlementsService(db as never).save(
      tenant.id,
      {
        expectedRevision: 0,
        mode: "legacy",
        features: Object.fromEntries(CONTROL_FEATURE_KEYS.map((key) => [key, key !== "chat"])),
        limits: Object.fromEntries(CONTROL_LIMIT_KEYS.map((key) => [key, 20])),
        reason: "Disposable RSA proof",
      },
      { userId: user.id, platformRole: "ADMIN" } as never,
    );
    identity = await startServiceApplication(IdentityModule, 0);
    const identityUrl = await identity.getUrl();
    const post = async (path: string, body: unknown) => {
      const response = await fetch(identityUrl + path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      assert.equal(response.status, 201);
      return response.json();
    };
    const secondTenant = await db.tenant.create({
      data: { name: "RSA second destination", slug: `rsa-second-${suffix}` },
    });
    const secondRoles = await seedTenantRoles(db as never, secondTenant.id);
    await db.tenantMembership.create({
      data: {
        tenantId: secondTenant.id,
        userId: user.id,
        roleId: secondRoles.tenant_admin.id,
      },
    });
    const selection = await post("/api/auth/tenant/login", { email: user.email, password });
    assert.equal(selection.tenantSelectionRequired, true);
    const tenantLogin = await post("/api/auth/tenant/select", {
      selectionToken: selection.tenantSelectionToken,
      tenantId: tenant.id,
    });
    const globalLogin = await post("/api/auth/login", { email: user.email, password });
    const jwt = new JwtService();
    const decoded = jwt.decode(tenantLogin.accessToken, { complete: true }) as {
      header: { alg: string };
    };
    assert.equal(decoded.header.alg, "RS256");
    const refreshed = await post("/api/auth/refresh", { refreshToken: tenantLogin.refreshToken });
    assert.equal(
      (jwt.decode(refreshed.accessToken, { complete: true }) as typeof decoded).header.alg,
      "RS256",
    );
    checks.push("unchanged email/password login and refresh issue RSA access without JWT_SECRET");
    async function consumer(domain: string) {
      const env = { ...process.env, TRIXUS_AUTH_TOKEN_ROLE: "verifier" };
      delete env.JWT_SECRET;
      delete env.JWT_REFRESH_SECRET;
      delete env.TRIXUS_JWT_PRIVATE_KEY;
      const worker = fork(__filename, ["consumer", domain], {
        env,
        stdio: ["ignore", "inherit", "inherit", "ipc"],
      });
      children.push(worker);
      const message = await new Promise<{ url: string; publicOnly: boolean }>((resolve, reject) => {
        worker.once("message", (value) => resolve(value as { url: string; publicOnly: boolean }));
        worker.once("error", reject);
        worker.once("exit", (code) => reject(new Error(`Consumer startup failed: ${code}`)));
      });
      assert.equal(message.publicOnly, true);
      return message.url;
    }
    const subscriptionsUrl = await consumer("subscriptions"),
      controlUrl = await consumer("control");
    const request = (url: string, token: string) =>
      fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    const products = subscriptionsUrl + "/api/subscriptions/products";
    const entitlements = controlUrl + `/api/platform/control/tenants/${tenant.id}/entitlements`;
    assert.equal((await request(products, tenantLogin.accessToken)).status, 200);
    assert.equal((await request(products, globalLogin.accessToken)).status, 403);
    assert.equal((await request(entitlements, globalLogin.accessToken)).status, 200);
    assert.equal((await request(entitlements, tenantLogin.accessToken)).status, 403);
    assert.equal((await request(products, tenantLogin.refreshToken)).status, 401);
    checks.push(
      "separate consumer processes validate public-only RSA, deny issuance/refresh and preserve global/tenant boundaries",
    );
    const config = identity.get(ConfigService),
      codec = new TokenCodec(jwt, config);
    const payload = await codec.verify(tenantLogin.accessToken, "JWT_SECRET");
    const { exp: _exp, iss: _iss, ...base } = payload as JwtPayload & { iss?: string };
    // JwtService rejects an existing exp together with expiresIn; iat remains valid.
    for (const typ of ["tenant_selection", "password_setup"] as const) {
      const token = await codec.sign({ ...base, typ }, "JWT_SECRET", "10m");
      assert.equal((await request(products, token)).status, 401);
    }
    assert.equal((await request(products, selection.tenantSelectionToken)).status, 401);
    checks.push(
      "real RSA destination selection is preserved and intermediate tokens cannot be used as access",
    );
    const realtime = new RealtimeAuthService(jwt, config, db as never);
    const context = await realtime.authenticate(tenantLogin.accessToken);
    assert.equal(context.tenantId, tenant.id);
    const expired = await codec.sign(base, "JWT_SECRET", -1);
    await assert.rejects(
      realtime.authenticate(expired),
      (error: unknown) =>
        error instanceof Error && "code" in error && error.code === "REALTIME_TOKEN_EXPIRED",
    );
    await db.tenant.update({ where: { id: tenant.id }, data: { status: "SUSPENDED" } });
    assert.equal((await request(products, tenantLogin.accessToken)).status, 401);
    await assert.rejects(realtime.authenticate(tenantLogin.accessToken));
    await db.tenant.update({ where: { id: tenant.id }, data: { status: "ACTIVE" } });
    await db.authSession.updateMany({
      where: { userId: user.id },
      data: { revokedAt: new Date() },
    });
    assert.equal((await request(products, tenantLogin.accessToken)).status, 401);
    assert.equal((await request(entitlements, globalLogin.accessToken)).status, 401);
    await assert.rejects(realtime.authenticate(tenantLogin.accessToken));
    checks.push(
      "HTTP/realtime preserve suspension and persisted revocation; realtime expiration code unchanged",
    );
    const invited = await db.user.create({
      data: {
        email: `rsa-invited-${suffix}@architecture.invalid`,
        name: "Invited proof",
        passwordHash: await hash(password, 10),
      },
    });
    await db.tenantMembership.create({
      data: {
        tenantId: tenant.id,
        userId: invited.id,
        roleId: roles.tenant_admin.id,
      },
    });
    await db.userInvitation.create({
      data: {
        tenantId: tenant.id,
        email: invited.email,
        roleId: roles.tenant_admin.id,
        tokenHash: randomUUID(),
        expiresAt: new Date(Date.now() + 600_000),
      },
    });
    const setup = await post("/api/auth/tenant/login", { email: invited.email, password });
    assert.equal(setup.passwordChangeRequired, true);
    assert.equal((await request(products, setup.passwordSetupToken)).status, 401);
    const completed = await post("/api/auth/password/required-change", {
      setupToken: setup.passwordSetupToken,
      newPassword: "New-Architecture-Only-2026",
      confirmPassword: "New-Architecture-Only-2026",
    });
    assert.equal((await request(products, completed.accessToken)).status, 200);
    const loggedOut = await fetch(identityUrl + "/api/auth/logout", {
      method: "POST",
      headers: { Authorization: `Bearer ${completed.accessToken}` },
    });
    assert.equal(loggedOut.status, 201);
    assert.equal((await request(products, completed.accessToken)).status, 401);
    checks.push(
      "real initial-password flow and logout preserve RSA sessions and immediate consumer revocation",
    );
    process.stdout.write(
      JSON.stringify({
        result: "IDENTITY_PUBLIC_KEY_ISOLATED_PROOF_PASSED",
        checks,
        externalMessagesSent: false,
      }) + "\n",
    );
  } finally {
    for (const worker of children) {
      if (worker.connected) {
        const ended = once(worker, "exit");
        worker.send("close");
        await ended;
      }
    }
    await identity?.close();
    await db.$disconnect();
  }
}
void (process.argv[2] === "consumer" ? child() : main()).catch((error) => {
  process.stderr.write(
    `IDENTITY_PUBLIC_KEY_ISOLATED_PROOF_FAILED: ${error instanceof Error ? error.message : "unknown"}\n`,
  );
  process.exitCode = 1;
});
