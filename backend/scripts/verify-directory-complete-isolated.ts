import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import type { TenantMembership } from "../src/generated/prisma";
import "reflect-metadata";
import assert from "node:assert/strict";
import { fork, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { randomBytes, randomUUID, generateKeyPairSync, createHmac } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";
import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { ModulesContainer } from "@nestjs/core";
import { io, type Socket } from "socket.io-client";
import { PrismaClient } from "../src/generated/prisma";
import { PrismaModule } from "../src/prisma/prisma.module";
import { IdentityModule } from "../src/service-composition/identity.module";
import { RealtimeModule } from "../src/realtime/realtime.module";
import { RealtimeService } from "../src/realtime/realtime.service";
import { DirectoryBridgeController } from "../src/messaging/directory-bridge.controller";
import { ContactProfilePictureSyncService } from "../src/messaging/contact-profile-picture-sync.service";
import { EvolutionClient } from "../src/messaging/evolution/evolution.client";
import { DirectoryRemoteBridge } from "../src/directory/directory-remote-bridge";
import { DirectoryEventOutboxWorker } from "../src/messaging/directory-event-outbox.worker";
import { startServiceApplication } from "../src/service-composition/http-application";
import { ControlTenantsService } from "../src/control/control-tenants.service";
import { ControlEntitlementsService } from "../src/control/control-entitlements.service";
import { CONTROL_FEATURE_KEYS, CONTROL_LIMIT_KEYS } from "../src/control/control-policy";
import {
  directoryCompleteProfileStatements,
  assertDirectoryCompleteSchema,
} from "../../scripts/architecture/directory-complete-db-profile.mjs";
type ProofResponse = {
  id: string;
  snapshotToken: string;
  cleanup?: string;
  items: { normalizedPhone: string }[];
};
function guard() {
  const u = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  assert.equal(u.hostname, "127.0.0.1");
  assert.equal(u.pathname, "/trixus_test_architecture");
}
async function consumer() {
  const loadArtifact = createRequire(__filename);
  guard();
  for (const k of ["JWT_SECRET", "JWT_REFRESH_SECRET", "TRIXUS_JWT_PRIVATE_KEY"])
    assert.equal(process.env[k], undefined);
  const { DirectoryModule } = loadArtifact(
    "../dist-services/directory/service-composition/directory.module.js",
  );
  const { startServiceApplication: start } = loadArtifact(
    "../dist-services/directory/service-composition/http-application.js",
  );
  let intervals = 0;
  const original = global.setInterval;
  global.setInterval = ((...a: Parameters<typeof setInterval>) => {
    intervals++;
    return original(...a);
  }) as typeof setInterval;
  const app = await start(DirectoryModule, 0, "verifier");
  global.setInterval = original;
  assert.equal(intervals, 0);
  const names = [...app.get(ModulesContainer).values()].flatMap((m) =>
    [...m.providers.values()].map((p) => p.instance?.constructor?.name),
  );
  assert.ok(
    !names.some((n: string) =>
      /Gateway|CleanupWorker|InactivityClosure|OutboxWorker/.test(n ?? ""),
    ),
  );
  process.send?.({ url: await app.getUrl(), intervals });
  process.on("message", (m) => {
    if (m === "close") void app.close().then(() => process.disconnect());
  });
}
@Module({
  imports: [PrismaModule, IdentityModule, RealtimeModule],
  controllers: [DirectoryBridgeController],
  providers: [
    ContactProfilePictureSyncService,
    EvolutionClient,
    DirectoryRemoteBridge,
    DirectoryEventOutboxWorker,
  ],
})
class TransportProofModule {}
async function main() {
  guard();
  const db = new PrismaClient();
  let child: ChildProcess | undefined,
    app: Awaited<ReturnType<typeof startServiceApplication>> | undefined,
    runtime: PrismaClient | undefined,
    socket: Socket | undefined;
  let externalPhone = "5511988887777";
  const provider = createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    res.end(
      JSON.stringify(
        req.url?.includes("fetchProfilePictureUrl")
          ? { profilePictureUrl: "https://architecture.invalid/profile.jpg" }
          : [
              {
                remoteJid: externalPhone + "@s.whatsapp.net",
                pushName: "Nome externo",
                profilePictureUrl: "https://architecture.invalid/profile.jpg",
              },
            ],
      ),
    );
  });
  const checks: string[] = [],
    shapes = new Set<string>();
  try {
    const [m] = await db.$queryRaw<
      Array<{ value: string }>
    >`SELECT current_setting('trixus.architecture_disposable',true) AS value`;
    assert.match(m.value, /^[a-f0-9]{48}$/);
    assert.equal(m.value, process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN);
    assertDirectoryCompleteSchema(
      readFileSync(resolve(__dirname, "../prisma/schema.prisma"), "utf8"),
    );
    const keys = generateKeyPairSync("rsa", { modulusLength: 2048 }),
      publicKey = keys.publicKey.export({ type: "spki", format: "pem" }).toString(),
      privateKey = keys.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
      secret = randomBytes(32).toString("hex");
    Object.assign(process.env, {
      TRIXUS_JWT_ASYMMETRIC_ENABLED: "true",
      TRIXUS_JWT_PUBLIC_KEY: publicKey,
      TRIXUS_JWT_PRIVATE_KEY: privateKey,
      TRIXUS_DIRECTORY_BRIDGE_SECRET: secret,
      TRIXUS_REALTIME_ENABLED: "true",
      TRIXUS_REALTIME_REDIS_ADAPTER_ENABLED: "false",
      TRIXUS_ROOT_TENANT_ID: "",
      TRIXUS_SESSION_CLEANUP_OWNER: "identity-worker",
    });
    await new Promise<void>((r) => provider.listen(0, "127.0.0.1", r));
    process.env.EVOLUTION_BASE_URL = "http://127.0.0.1:" + (provider.address() as AddressInfo).port;
    process.env.EVOLUTION_API_KEY = "synthetic-only-key";
    const suffix = randomUUID(),
      actor = await db.user.create({
        data: {
          email: `directory-${suffix}@architecture.invalid`,
          name: "Fixture actor",
          passwordHash: "not-login",
          platformRole: "ADMIN",
        },
      }),
      current = { userId: actor.id, platformRole: "ADMIN", surface: "platform" } as never,
      control = new ControlEntitlementsService(db as never),
      tenants = new ControlTenantsService(db as never, control),
      features = Object.fromEntries(CONTROL_FEATURE_KEYS.map((k) => [k, true])),
      limits = Object.fromEntries(CONTROL_LIMIT_KEYS.map((k) => [k, 1000]));
    async function fixture(tag: string) {
      return tenants.create(
        {
          name: "Directory " + tag,
          slug: tag + "-" + suffix,
          initialStatus: "ACTIVE",
          timezone: "America/Sao_Paulo",
          locale: "pt-BR",
          admin: {
            email: `${tag}-${suffix}@architecture.invalid`,
            name: "Fixture admin",
            password: "Directory-Fixture-2026",
          },
          entitlements: {
            expectedRevision: 0,
            mode: "legacy",
            features,
            limits,
            reason: "Directory fixture",
          },
        } as never,
        current,
      );
    }
    const a = await fixture("directory-a"),
      b = await fixture("directory-b");
    await db.tenantOnboarding.updateMany({
      where: { tenantId: { in: [a.tenant.id, b.tenant.id] } },
      data: { status: "COMPLETED" },
    });
    const member = await db.tenantMembership.findUniqueOrThrow({ where: { id: a.membershipId } }),
      otherMember = await db.tenantMembership.findUniqueOrThrow({ where: { id: b.membershipId } }),
      jwt = new JwtService();
    async function mint(member: TenantMembership) {
      const session = await db.authSession.create({
        data: {
          tenantId: member.tenantId,
          userId: member.userId,
          membershipId: member.id,
          expiresAt: new Date(Date.now() + 600000),
        },
      });
      return jwt.signAsync(
        {
          sub: member.userId,
          tenantId: member.tenantId,
          membershipId: member.id,
          roleId: member.roleId,
          roleKey: "tenant_admin",
          platformRole: "USER",
          surface: "tenant",
          aud: "trixus-tenant",
          typ: "access",
          sid: session.id,
          iatMs: Date.now(),
        },
        { privateKey, algorithm: "RS256", issuer: "trixus-identity", expiresIn: "10m" },
      );
    }
    const token = await mint(member),
      other = await mint(otherMember);
    app = await startServiceApplication(TransportProofModule, 0, "issuer");
    const transportUrl = await app.getUrl();
    app.get(ConfigService).set("TRIXUS_DIRECTORY_BRIDGE_URL", transportUrl);
    app.get(ConfigService).set("TRIXUS_DIRECTORY_BRIDGE_SECRET", secret);
    app.get(ConfigService).set("TRIXUS_REALTIME_ENABLED", "true");
    app.get(ConfigService).set("TRIXUS_REALTIME_REDIS_ADAPTER_ENABLED", "false");
    const role = "trixus_directory_complete_" + randomBytes(6).toString("hex"),
      password = randomBytes(32).toString("hex");
    await db.$executeRawUnsafe(
      `CREATE ROLE "${role}" LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '${password}'`,
    );
    const sql = directoryCompleteProfileStatements({
        role,
        database: "trixus_test_architecture",
        acknowledgeDirectoryAuthority: true,
      }),
      apply = () =>
        db.$transaction(
          async (tx) => {
            for (const s of sql) await tx.$executeRawUnsafe(s);
          },
          { timeout: 30000 },
        );
    await assert.rejects(apply(), /CREATE\/TEMP/);
    await db.$executeRaw`REVOKE TEMP ON DATABASE trixus_test_architecture FROM PUBLIC`;
    await apply();
    await apply();
    const url = new URL(process.env.DATABASE_URL!);
    url.username = role;
    url.password = password;
    runtime = new PrismaClient({ datasourceUrl: url.toString() });
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      DATABASE_URL: url.toString(),
      TRIXUS_AUTH_TOKEN_ROLE: "verifier",
      TRIXUS_DIRECTORY_BRIDGE_URL: transportUrl,
    };
    for (const k of [
      "JWT_SECRET",
      "JWT_REFRESH_SECRET",
      "TRIXUS_JWT_PRIVATE_KEY",
      "TRIXUS_REFRESH_KEY_RING",
      "TRIXUS_TEST_DATABASE_URL",
    ])
      delete env[k];
    child = fork(__filename, ["--consumer"], {
      env,
      stdio: ["ignore", "ignore", "inherit", "ipc"],
    });
    const base = await new Promise<string>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error("Directory startup timeout")), 30000);
      child!.once("message", (m: { url: string }) => {
        clearTimeout(t);
        resolve(m.url);
      });
      child!.once("exit", (c) => {
        clearTimeout(t);
        reject(new Error("Directory startup exit " + c));
      });
    });
    async function req(
      method: string,
      path: string,
      body?: unknown,
      status = method === "POST" ? 201 : 200,
      auth = token,
    ) {
      const r = await fetch(base + "/api" + path, {
        method,
        headers: { authorization: "Bearer " + auth, "content-type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const value = (await r.json()) as ProofResponse;
      assert.equal(r.status, status, method + " " + path + ": " + JSON.stringify(value));
      if (status < 300 && path != "/health/live")
        shapes.add(method + " " + path.split("?")[0].replace(/[a-f0-9]{8}-[a-f0-9-]{27}/g, ":id"));
      return value;
    }
    await req("GET", "/health/live");
    for (const path of ["/auth/me", "/messaging/connections", "/socket.io"])
      await req("GET", path, undefined, 404);
    const country = await db.country.upsert({
        where: { code: "BR" },
        create: { code: "BR", name: "Brasil" },
        update: {},
      }),
      division = await db.administrativeDivision.upsert({
        where: { countryId_code: { countryId: country.id, code: "PF" } },
        create: { countryId: country.id, code: "PF", name: "Fixture State" },
        update: {},
      }),
      city = await db.city.create({
        data: {
          name: "Fixture City",
          normalizedName: "fixture city",
          dedupeKey: "fixture-" + suffix,
          countryId: country.id,
          divisionId: division.id,
        },
      });
    await req("GET", "/locations/countries");
    await req("GET", "/locations/divisions?countryCode=BR");
    await req("GET", "/locations/cities?q=Fixture");
    await req("GET", "/locations/cities/" + city.id);
    const customer = await req("POST", "/crm/customers", {
      name: "Cliente Fixture",
      cityId: city.id,
    });
    await req("GET", "/crm/customers");
    await req("GET", "/crm/customers/" + customer.id);
    await req("PATCH", "/crm/customers/" + customer.id, { name: "Cliente atualizado" });
    const branch = await req("POST", `/crm/customers/${customer.id}/branches`, {
      name: "Matriz",
      city: "Fixture",
      state: "PF",
    });
    await req("GET", `/crm/customers/${customer.id}/branches`);
    await req("PATCH", `/crm/customers/${customer.id}/branches/${branch.id}`, {
      name: "Matriz atualizada",
      city: "Fixture",
      state: "PF",
    });
    const customerDept = await req("POST", `/crm/customers/${customer.id}/departments`, {
      name: "Comercial",
    });
    await req("GET", `/crm/customers/${customer.id}/departments`);
    await req("PATCH", `/crm/customers/${customer.id}/departments/${customerDept.id}`, {
      name: "Comercial atualizado",
    });
    const cp = await req("POST", "/crm/contact-profiles", { name: "Perfil Fixture" }),
      cd = await req("POST", "/crm/contact-departments", { name: "Setor Fixture" });
    for (const [type, obj] of [
      ["profiles", cp],
      ["departments", cd],
    ] as const) {
      await req("GET", "/crm/contact-" + type);
      await req("PATCH", "/crm/contact-" + type + "/" + obj.id, { name: "Atualizado " + type });
    }
    const field = await req("POST", "/crm/contact-custom-fields", {
      label: "Texto Fixture",
      type: "TEXT",
    });
    await req("GET", "/crm/contact-custom-fields");
    await req("PATCH", "/crm/contact-custom-fields/" + field.id, { label: "Texto atual" });
    await req("PATCH", "/crm/contact-custom-fields/reorder", { fieldIds: [field.id] });
    await req("GET", "/crm/contact-custom-fields/" + field.id + "/deletion-preview");
    const connection = await db.messagingConnection.create({
      data: {
        tenantId: a.tenant.id,
        name: "Fixture WhatsApp",
        externalReference: "fixture-instance",
        providerType: "EVOLUTION",
        status: "CONNECTED",
      },
    });
    const contact = await req("POST", "/crm/contacts", {
      name: "Pessoa Fixture",
      phone: "5511977776666",
      customerId: customer.id,
      customerBranchId: branch.id,
      customerDepartmentId: customerDept.id,
      contactProfileId: cp.id,
      instanceIds: [connection.id],
      avatarUrl: "https://architecture.invalid/existing.jpg",
      customFields: { [field.id]: "Texto" },
    });
    await req("GET", "/crm/contacts/options");
    await req("GET", "/crm/contacts/" + contact.id);
    await req("GET", "/crm/contacts?q=Pessoa&pageSize=1");
    await req("GET", "/crm/contacts?sortBy=instance");
    await req("GET", "/crm/contacts?priorityInstance=" + connection.id);
    await req("GET", `/crm/customers/${customer.id}/contacts`);
    await req("GET", "/crm/group-contact-picker");
    await req("GET", "/crm/message-contact-picker");
    await req("PATCH", "/crm/contacts/" + contact.id, { name: "Pessoa Atualizada" });
    await req("PATCH", "/crm/contacts/" + contact.id + "/customer", { customerId: customer.id });
    await req("PATCH", "/crm/contacts/bulk", {
      contactIds: [contact.id],
      email: "fixture@architecture.invalid",
    });
    await req("GET", "/crm/contacts/" + contact.id, undefined, 404, other);
    await req("PATCH", "/crm/contacts/" + contact.id, { name: "Foreign" }, 404, other);
    await req("POST", "/crm/contacts", { name: "Pessoa repetida", phone: "5511977776666" }, 409);
    const imported = await req("POST", "/crm/contacts/import/agenda/preview", {
      connectionId: connection.id,
    });
    await req("POST", "/crm/contacts/import/agenda", {
      connectionId: connection.id,
      selectedPhones: imported.items.map(
        (item: { normalizedPhone: string }) => item.normalizedPhone,
      ),
    });
    const tag = await req("POST", "/tags", { name: "Etiqueta Fixture" });
    await req("GET", "/tags");
    await req("PATCH", "/tags/" + tag.id, { name: "Etiqueta atual" });
    await req("POST", `/contacts/${contact.id}/tags/${tag.id}`, {});
    await req("GET", "/crm/tags");
    await req("DELETE", `/contacts/${contact.id}/tags/${tag.id}`);
    const tagPreview = await req("GET", "/tags/" + tag.id + "/deletion-preview");
    await req("DELETE", "/tags/" + tag.id, { snapshotToken: tagPreview.snapshotToken });
    const dept = await req("POST", "/departments", {
      name: "Departamento Fixture",
      connectionIds: [],
    });
    await req("GET", "/departments");
    await req("GET", "/departments/chat-scope");
    await req("GET", "/departments/connection-options");
    await req("GET", "/departments/" + dept.id);
    await req("PATCH", "/departments/" + dept.id, { name: "Departamento atual" });
    await req("POST", `/departments/${dept.id}/members`, { membershipId: member.id });
    await req("DELETE", `/departments/${dept.id}/members/${member.id}`);
    await req("GET", "/departments/" + dept.id + "/deactivation-preview");
    await req("POST", "/departments/" + dept.id + "/deactivate", { targets: [] });
    const dp = await req("GET", "/departments/" + dept.id + "/deletion-preview");
    await req("DELETE", "/departments/" + dept.id, { snapshotToken: dp.snapshotToken });
    // Real photo/name enrichment through the signed process bridge and the original Chat synchronizer.
    externalPhone = "5511966665555";
    const target = await db.contact.create({
      data: {
        tenantId: a.tenant.id,
        name: externalPhone,
        phone: externalPhone,
        normalizedPhone: "+" + externalPhone,
        instance: connection.id,
        instanceIds: [connection.id],
      },
    });
    await req("GET", "/crm/contacts?q=" + externalPhone);
    for (let i = 0; i < 100; i++) {
      const c = await db.contact.findUniqueOrThrow({ where: { id: target.id } });
      if (c.name === "Nome externo" && c.avatarUrl) break;
      await delay(20);
    }
    const enriched = await db.contact.findUniqueOrThrow({ where: { id: target.id } });
    assert.equal(enriched.name, "Nome externo");
    assert.equal(enriched.avatarUrl, "https://architecture.invalid/profile.jpg");
    // Realtime invalidation is accepted only by a live Chat transport, and failed attempts remain recoverable.
    socket = io(transportUrl + "/realtime", {
      transports: ["websocket"],
      auth: { accessToken: token },
      reconnection: false,
    });
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error("Socket ready timeout")), 5000);
      socket!.once("realtime.ready", () => {
        clearTimeout(t);
        resolve();
      });
    });
    let updates = 0;
    socket.on("contact.updated", () => {
      updates++;
    });
    await req("PATCH", "/crm/contacts/" + contact.id, { name: "Evento entregue" });
    await delay(70);
    assert.ok(updates > 0);
    app.get(ConfigService).set("TRIXUS_REALTIME_ENABLED", "false");
    await req("PATCH", "/crm/contacts/" + contact.id, { name: "Evento pendente" });
    const pending = await db.outboxEvent.findFirstOrThrow({
      where: {
        tenantId: a.tenant.id,
        type: "directory.event.publish.requested",
        status: { in: ["PENDING", "FAILED", "PROCESSING"] },
      },
    });
    app.get(ConfigService).set("TRIXUS_REALTIME_ENABLED", "true");
    await app.get(DirectoryEventOutboxWorker).processPending();
    assert.equal(
      (await db.outboxEvent.findUniqueOrThrow({ where: { id: pending.id } })).status,
      "PROCESSED",
    );
    const bad = await fetch(transportUrl + "/api/internal/directory-bridge", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        version: 1,
        operation: "event.contact",
        payload: { tenantId: a.tenant.id, contactId: contact.id },
      }),
    });
    assert.equal(bad.status, 401);
    async function signedBridge(operation: string, payload: unknown) {
      const body = JSON.stringify({ version: 1, operation, payload }),
        timestamp = String(Date.now()),
        nonce = randomUUID();
      const headers = {
        "content-type": "application/json",
        "x-trixus-time": timestamp,
        "x-trixus-nonce": nonce,
        "x-trixus-signature": createHmac("sha256", secret)
          .update(timestamp + "." + nonce + "." + body)
          .digest("hex"),
      };
      return () =>
        fetch(transportUrl + "/api/internal/directory-bridge", { method: "POST", headers, body });
    }
    const replay = await signedBridge("event.contact", {
      tenantId: a.tenant.id,
      contactId: contact.id,
    });
    assert.equal((await replay()).status, 201);
    assert.equal((await replay()).status, 409);
    assert.equal(
      (
        await (
          await signedBridge("event.contact", { tenantId: b.tenant.id, contactId: contact.id })
        )()
      ).status,
      400,
    );
    assert.equal(
      (await (await signedBridge("constructor", { tenantId: a.tenant.id }))()).status,
      400,
    );
    const portalLinks = await Promise.all(
      [contact.id, target.id].map((contactId) =>
        db.customerPortalAccess.create({
          data: {
            tenantId: a.tenant.id,
            customerId: customer.id,
            contactId,
            membershipId: member.id,
            userId: member.userId,
            login: "fixture@example.invalid",
            accessProfile: "FULL_ACCESS",
            branchId: branch.id,
          },
        }),
      ),
    );
    const portalSessions = await Promise.all(
      portalLinks.map((link) =>
        db.authSession.create({
          data: {
            tenantId: a.tenant.id,
            userId: member.userId,
            membershipId: member.id,
            portalAccessId: link.id,
            expiresAt: new Date(Date.now() + 600000),
          },
        }),
      ),
    );
    await req("PATCH", "/crm/contacts/" + contact.id, { active: false });
    assert.ok(
      (await db.authSession.findUniqueOrThrow({ where: { id: portalSessions[0].id } })).revokedAt,
    );
    assert.equal(
      (await db.authSession.findUniqueOrThrow({ where: { id: portalSessions[1].id } })).revokedAt,
      null,
    );
    assert.equal(
      (await db.customerPortalAccess.findUniqueOrThrow({ where: { id: portalLinks[1].id } }))
        .active,
      true,
    );
    await req("PATCH", "/crm/contacts/" + contact.id, { active: true });
    await req("PATCH", "/crm/contacts/bulk", { contactIds: [contact.id], delete: true });
    const restored = await req("POST", "/crm/contacts", {
      name: "Restaurado",
      phone: "5511977776666",
    });
    assert.equal(restored.id, contact.id);
    const mediaConversation = await db.conversation.create({
      data: { tenantId: a.tenant.id, contactId: contact.id, status: "FECHADA" },
    });
    await db.message.create({
      data: {
        tenantId: a.tenant.id,
        conversationId: mediaConversation.id,
        direction: "INBOUND",
        type: "DOCUMENT",
        content: "Fixture media",
        mediaStorageKey: "synthetic/directory-owned-test.txt",
      },
    });
    const impact = await req("GET", "/crm/contacts/" + contact.id + "/deletion-impact");
    const deletedContact = await req("DELETE", "/crm/contacts/" + contact.id, {
      snapshotToken: impact.snapshotToken,
    });
    assert.equal(deletedContact.cleanup, "pending");
    assert.equal(
      (
        await db.outboxEvent.findFirstOrThrow({
          where: {
            tenantId: a.tenant.id,
            type: "messaging.media.cleanup.requested",
            aggregateId: contact.id,
          },
        })
      ).status,
      "PENDING",
    );
    await req("DELETE", "/crm/contact-custom-fields/" + field.id, {
      snapshotToken: (
        await req("GET", "/crm/contact-custom-fields/" + field.id + "/deletion-preview")
      ).snapshotToken,
    });
    await req("DELETE", "/crm/contact-profiles/" + cp.id);
    await req("DELETE", "/crm/contact-departments/" + cd.id);
    await db.customerPortalAccess.delete({ where: { id: portalLinks[1].id } });
    await req("DELETE", `/crm/customers/${customer.id}/branches/${branch.id}`);
    await req("DELETE", `/crm/customers/${customer.id}/departments/${customerDept.id}`);
    await req("DELETE", "/crm/customers/" + customer.id);
    await control.save(
      a.tenant.id,
      {
        expectedRevision: 1,
        mode: "legacy",
        features: { ...features, chat: false },
        limits,
        reason: "Optional Chat proof",
      } as never,
      current,
    );
    await req("POST", "/crm/customers", { name: "Sem Chat" });
    await req("GET", "/crm/customers");
    const forbidden = [
      'SELECT "passwordHash" FROM users LIMIT 0',
      'SELECT "tokenHash" FROM user_invitations LIMIT 0',
      "UPDATE users SET status=status WHERE false",
      "DELETE FROM auth_sessions WHERE false",
      "INSERT INTO auth_sessions(id) VALUES ('forbidden')",
      "UPDATE tenant_subscriptions SET status=status WHERE false",
      "UPDATE tenants SET status=status WHERE false",
      "SELECT * FROM commercial_contracts LIMIT 0",
      "DELETE FROM customers WHERE false",
      'SELECT * FROM "_prisma_migrations" LIMIT 0',
      "TRUNCATE contacts",
      "CREATE TABLE directory_forbidden(id int)",
      "CREATE TEMP TABLE directory_forbidden(id int)",
      "CREATE SCHEMA directory_forbidden",
      "CREATE ROLE directory_forbidden",
      "SET ROLE postgres",
    ];
    for (const query of forbidden)
      await assert.rejects(
        runtime.$queryRawUnsafe(query),
        (e: unknown) =>
          !!e &&
          typeof e === "object" &&
          "meta" in e &&
          (e.meta as { code?: string })?.code === "42501",
        query,
      );
    assert.equal(shapes.size, 65);
    checks.push(
      "full compiled Directory with public key and 47-table column profile serves cadastral routes without login, gateway, timers or workers; another tenant cannot mutate IDs",
    );
    checks.push(
      "original Chat photo/name synchronization and agenda execute through signed HTTP process port, using a synthetic local Evolution provider; no no-op",
    );
    checks.push(
      "live Socket.IO receives post-commit contact event; transport failure persists an event and the real Chat retry worker delivers it; unsigned caller denied",
    );
    checks.push(
      "restoration keeps contact ID; Chat-disabled customers remain usable; no credential/global-user writes or DDL",
    );
    console.log(
      JSON.stringify({
        result: "DIRECTORY_COMPLETE_ISOLATED_PASSED",
        routeShapes: [...shapes].sort(),
        routeCount: shapes.size,
        restrictedSqlTables: 47,
        negativeSqlStatements: forbidden.length,
        publicKeyOnlyConsumer: true,
        realSignedBridge: true,
        signedReplayAndForeignScopeDenied: true,
        photoAndNameEnrichmentObserved: true,
        realEventRetryObserved: true,
        passiveDirectory: true,
        currentEnvironmentsChanged: false,
        checks,
      }),
    );
  } finally {
    socket?.disconnect();
    if (child && child.exitCode === null) {
      if (child.connected) {
        const end = once(child, "exit");
        child.send("close");
        await end;
      } else child.kill("SIGKILL");
    }
    await app?.close();
    await runtime?.$disconnect();
    await db.$disconnect();
    await new Promise<void>((r) => provider.close(() => r()));
  }
}
(process.argv.includes("--consumer") ? consumer() : main()).catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
