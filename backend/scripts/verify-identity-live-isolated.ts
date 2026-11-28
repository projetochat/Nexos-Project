import "reflect-metadata";
type AuthTokens = { accessToken: string; refreshToken: string };
import assert from "node:assert/strict";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { io, type Socket } from "socket.io-client";
import { hash } from "bcryptjs";
import { JwtService } from "@nestjs/jwt";
import { ConfigService } from "@nestjs/config";
import { PrismaClient } from "../src/generated/prisma";
import { AppModule } from "../src/app.module";
import { createServiceApplication } from "../src/service-composition/http-application";
import { ControlTenantsService } from "../src/control/control-tenants.service";
import { ControlEntitlementsService } from "../src/control/control-entitlements.service";
import { CONTROL_FEATURE_KEYS, CONTROL_LIMIT_KEYS } from "../src/control/control-policy";
import { RealtimeService } from "../src/realtime/realtime.service";
async function main() {
  const url = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/trixus_test_architecture");
  process.env.TRIXUS_REALTIME_ENABLED = "true";
  process.env.TRIXUS_REALTIME_REDIS_ADAPTER_ENABLED = "false";
  process.env.TRIXUS_ROOT_TENANT_ID = "";
  process.env.TRIXUS_SESSION_CLEANUP_OWNER = "identity-worker";
  process.env.TRIXUS_STORAGE_LOCAL_PATH = "/tmp/identity-live-files";
  process.env.TRIXUS_MESSAGE_STORAGE_LOCAL_PATH = "/tmp/identity-live-messages";
  const db = new PrismaClient();
  let app: Awaited<ReturnType<typeof createServiceApplication>> | undefined;
  const sockets: Socket[] = [];
  const checks: string[] = [];
  try {
    const [marker] = await db.$queryRaw<
      Array<{ value: string }>
    >`SELECT current_setting('trixus.architecture_disposable',true) AS value`;
    assert.match(marker.value, /^[a-f0-9]{48}$/);
    assert.equal(marker.value, process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN);
    const suffix = randomUUID(),
      password = "Identity-Live-Fixture-2026",
      passwordHash = await hash(password, 10);
    const actor = await db.user.create({
        data: {
          email: `live-${suffix}@architecture.invalid`,
          name: "Fixture admin",
          passwordHash,
          platformRole: "ADMIN",
        },
      }),
      current = { userId: actor.id, platformRole: "ADMIN", surface: "platform" } as never;
    const control = new ControlEntitlementsService(db as never),
      tenants = new ControlTenantsService(db as never, control),
      features = Object.fromEntries(CONTROL_FEATURE_KEYS.map((k) => [k, true])),
      limits = Object.fromEntries(CONTROL_LIMIT_KEYS.map((k) => [k, 20]));
    async function fixture(tag: string) {
      return tenants.create(
        {
          name: "Live " + tag,
          slug: tag + "-" + suffix,
          initialStatus: "ACTIVE",
          timezone: "America/Sao_Paulo",
          locale: "pt-BR",
          admin: { email: `${tag}-${suffix}@architecture.invalid`, name: "Fixture user", password },
          entitlements: {
            expectedRevision: 0,
            mode: "legacy",
            features,
            limits,
            reason: "Live identity proof",
          },
        } as never,
        current,
      );
    }
    const a = await fixture("live-a"),
      b = await fixture("live-b");
    await db.tenantOnboarding.updateMany({
      where: { tenantId: { in: [a.tenant.id, b.tenant.id] } },
      data: { status: "COMPLETED" },
    });
    const member = await db.tenantMembership.findUniqueOrThrow({ where: { id: a.membershipId } });
    const connections = await Promise.all(
      ["a", "b"].map((tag) =>
        db.messagingConnection.create({
          data: { tenantId: a.tenant.id, name: "Fixture " + tag, providerType: "DEVELOPMENT" },
        }),
      ),
    );
    const role = await db.role.create({
      data: {
        tenantId: a.tenant.id,
        key: "live_reader",
        name: "Fixture reader",
        metadata: { connectionIds: [connections[0].id], departmentIds: [] },
        permissions: {
          create: [{ permissionId: "conversations.read" }, { permissionId: "contacts.read" }],
        },
      },
    });
    await db.tenantMembership.update({ where: { id: member.id }, data: { roleId: role.id } });
    await db.tenantMembership.create({
      data: { tenantId: a.tenant.id, userId: actor.id, roleId: role.id },
    });
    await db.platformSetting.upsert({
      where: { key: "root_tenant_registry" },
      create: { key: "root_tenant_registry", value: { tenantId: a.tenant.id } },
      update: { value: { tenantId: a.tenant.id } },
    });
    app = await createServiceApplication(AppModule);
    app.get(ConfigService).set("TRIXUS_REALTIME_ENABLED", "true");
    app.get(ConfigService).set("TRIXUS_REALTIME_REDIS_ADAPTER_ENABLED", "false");
    assert.equal(app.get(RealtimeService).config.enabled, true);
    await app.listen(0, "127.0.0.1");
    const base = await app.getUrl(),
      realtime = app.get(RealtimeService);
    async function request<T = Record<string, unknown>>(
      path: string,
      token?: string,
      body?: unknown,
      expected = body ? 201 : 200,
    ) {
      const r = await fetch(base + "/api" + path, {
        method: body ? "POST" : "GET",
        headers: {
          "content-type": "application/json",
          ...(token ? { authorization: "Bearer " + token } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      const data = (await r.json()) as T;
      assert.equal(r.status, expected, path + ": " + JSON.stringify(data));
      return data;
    }
    const login = () =>
      request<AuthTokens>("/auth/tenant/login", undefined, {
        email: `live-a-${suffix}@architecture.invalid`,
        password,
      });
    const internal = await login(),
      other = await request<AuthTokens>("/auth/tenant/login", undefined, {
        email: `live-b-${suffix}@architecture.invalid`,
        password,
      }),
      global = await request<AuthTokens>("/auth/platform/login", undefined, {
        email: actor.email,
        password,
      });
    await request(
      "/auth/tenant/login",
      undefined,
      { email: `live-a-${suffix}@architecture.invalid`, password: "incorrect" },
      401,
    );
    async function connect(token: string) {
      const socket = io(base + "/realtime", {
        path: "/socket.io",
        transports: ["websocket"],
        auth: { accessToken: token },
        reconnection: false,
        autoConnect: false,
      });
      sockets.push(socket);
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error("Socket ready timeout")), 5000);
        socket.once("realtime.ready", () => {
          clearTimeout(timeout);
          resolve();
        });
        socket.once("realtime.error", (x) => {
          clearTimeout(timeout);
          reject(new Error(JSON.stringify(x)));
        });
        socket.once("realtime.auth_failed", (x) => {
          clearTimeout(timeout);
          reject(new Error(JSON.stringify(x)));
        });
        socket.once("connect_error", (e) => {
          clearTimeout(timeout);
          reject(e);
        });
        socket.connect();
      });
      return socket;
    }
    const socket = await connect(internal.accessToken),
      otherSocket = await connect(other.accessToken);
    const received: string[] = [],
      foreign: string[] = [];
    socket.on("conversation.updated", (e) => received.push(e.data.proof));
    otherSocket.on("conversation.updated", (e) => foreign.push(e.data.proof));
    async function emit(connectionId: string, proof: string) {
      realtime.publish({ tenantId: a.tenant.id }, "conversation.updated", { connectionId, proof });
      await delay(70);
    }
    await emit(connections[0].id, "allowed");
    assert.deepEqual(received, ["allowed"]);
    assert.deepEqual(foreign, []);
    await db.role.update({
      where: { id: role.id },
      data: { metadata: { connectionIds: [connections[1].id], departmentIds: [] } },
    });
    await emit(connections[0].id, "old-instance");
    await emit(connections[1].id, "new-instance");
    assert.deepEqual(received, ["allowed", "new-instance"]);
    await db.rolePermission.deleteMany({
      where: { roleId: role.id, permissionId: "conversations.read" },
    });
    await emit(connections[1].id, "removed-permission");
    assert.deepEqual(received, ["allowed", "new-instance"]);
    await db.rolePermission.create({
      data: { roleId: role.id, permissionId: "conversations.read" },
    });
    await db.platformSetting.update({
      where: { key: "root_tenant_registry" },
      data: { value: { tenantId: b.tenant.id } },
    });
    await control.save(
      a.tenant.id,
      {
        expectedRevision: 1,
        mode: "legacy",
        features: { ...features, chat: false },
        limits,
        reason: "Live Chat removal",
      } as never,
      current,
    ); // The fixture root was moved first: root availability cannot be disabled.
    await db.platformSetting.update({
      where: { key: "root_tenant_registry" },
      data: { value: { tenantId: b.tenant.id } },
    });
    await emit(connections[1].id, "disabled-chat");
    assert.deepEqual(received, ["allowed", "new-instance"]);
    await control.save(
      a.tenant.id,
      {
        expectedRevision: 2,
        mode: "legacy",
        features,
        limits,
        reason: "Restore live Chat",
      } as never,
      current,
    );
    await emit(connections[1].id, "restored-chat");
    assert.deepEqual(received, ["allowed", "new-instance", "restored-chat"]);
    async function disconnectedAfter(socket: Socket, change: () => Promise<unknown>) {
      await change();
      const closed = new Promise<void>((resolve, reject) => {
        const t = setTimeout(() => reject(new Error("Socket revalidation timeout")), 3000);
        socket.once("disconnect", () => {
          clearTimeout(t);
          resolve();
        });
      });
      socket.emit("presence.heartbeat", { status: "online" });
      await closed;
    }
    await disconnectedAfter(socket, () =>
      db.tenantMembership.update({ where: { id: member.id }, data: { status: "DISABLED" } }),
    );
    await request("/auth/me", internal.accessToken, undefined, 401);
    await db.tenantMembership.update({ where: { id: member.id }, data: { status: "ACTIVE" } });
    const revoked = await login(),
      revokedSocket = await connect(revoked.accessToken);
    const payload = new JwtService().decode<{ sid: string }>(revoked.accessToken);
    assert.equal(typeof payload.sid, "string");
    await disconnectedAfter(revokedSocket, () =>
      db.authSession.update({ where: { id: payload.sid }, data: { revokedAt: new Date() } }),
    );
    await request("/auth/me", revoked.accessToken, undefined, 401);
    const expired = await login(),
      expiredSocket = await connect(expired.accessToken),
      expiredPayload = new JwtService().decode<{ sid: string }>(expired.accessToken);
    assert.equal(typeof expiredPayload.sid, "string");
    await disconnectedAfter(expiredSocket, () =>
      db.authSession.update({
        where: { id: expiredPayload.sid },
        data: { expiresAt: new Date(Date.now() - 1000) },
      }),
    );
    await request("/auth/me", expired.accessToken, undefined, 401);
    checks.push(
      "real established Socket.IO connections revalidate instance/profile/module changes, tenant isolation, inactive membership, persisted expiry and own-session revocation; HTTP matches those denials",
    );
    await db.platformSetting.update({
      where: { key: "root_tenant_registry" },
      data: { value: { tenantId: a.tenant.id } },
    });
    const derived = await request<AuthTokens>(
      "/platform/operational-context",
      global.accessToken,
      {},
    );
    await request("/auth/me", derived.accessToken);
    await db.platformSetting.update({
      where: { key: "root_tenant_registry" },
      data: { value: { tenantId: b.tenant.id } },
    });
    await request("/auth/me", derived.accessToken, undefined, 401);
    await request("/auth/refresh", undefined, { refreshToken: derived.refreshToken }, 401);
    checks.push(
      "root registry change invalidates the previous derived HTTP/refresh context without implicit global authority; deferred parent-session realtime issue remains untouched",
    );
    const verifier = randomBytes(32).toString("base64url"),
      challenge = createHash("sha256").update(verifier).digest("base64url");
    const handoffBody = {
      tenantId: a.tenant.id,
      membershipId: member.id,
      reason: "Fixture HTTP admission",
      codeChallenge: challenge,
    };
    await request("/platform/impersonation/handoff", other.accessToken, handoffBody, 403);
    const handoff = await request<{ code: string }>(
      "/platform/impersonation/handoff",
      global.accessToken,
      handoffBody,
    );
    await request(
      "/auth/impersonation/exchange",
      undefined,
      { code: handoff.code, codeVerifier: randomBytes(32).toString("base64url") },
      400,
    );
    const impersonated = await request<AuthTokens>("/auth/impersonation/exchange", undefined, {
      code: handoff.code,
      codeVerifier: verifier,
    });
    await request(
      "/auth/impersonation/exchange",
      undefined,
      { code: handoff.code, codeVerifier: verifier },
      400,
    );
    await request("/auth/me", impersonated.accessToken);
    const impersonatedSocket = await connect(impersonated.accessToken);
    const stopped = new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error("Stopped impersonation socket timeout")), 3000);
      impersonatedSocket.once("disconnect", () => {
        clearTimeout(t);
        resolve();
      });
    });
    await request("/auth/impersonation/stop", impersonated.accessToken, {});
    impersonatedSocket.emit("presence.heartbeat", { status: "online" });
    await stopped;
    await request("/auth/me", impersonated.accessToken, undefined, 401);
    checks.push(
      "real HTTP handoff admission requires global context, validates PKCE, consumes once, and stop revokes profile and the established socket; entitlements finding is not altered",
    );
    console.log(
      JSON.stringify({
        result: "IDENTITY_LIVE_HTTP_SOCKET_ISOLATED_PASSED",
        realSocketIo: true,
        twoTenants: true,
        existingConnectionsRevalidated: true,
        httpHandoffAdmission: true,
        rootChangeHttp: true,
        deferredCorrectionsApplied: false,
        currentEnvironmentsChanged: false,
        checks,
      }),
    );
  } finally {
    for (const s of sockets) s.disconnect();
    await app?.close();
    await db.$disconnect();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
