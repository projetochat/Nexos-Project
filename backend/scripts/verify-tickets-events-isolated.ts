import { Module } from "@nestjs/common";
import { PrismaModule } from "../src/prisma/prisma.module";
import { AuthCoreModule } from "../src/auth/auth-core.module";
import { RealtimeModule } from "../src/realtime/realtime.module";
import { TicketEventBridgeController } from "../src/messaging/ticket-event-bridge.controller";
import { QueueProducerModule } from "../src/queue/queue-producer.module";
import { MessagesController } from "../src/conversations/messages.controller";
import { MessagesService } from "../src/conversations/messages.service";
import { MessageMediaRecoveryService } from "../src/conversations/message-media-recovery.service";
import { MessagingOutboundService } from "../src/messaging/messaging-outbound.service";
import { MessagingOutboundWorker } from "../src/messaging/messaging-outbound.worker";
import { MessagingProviderRegistry } from "../src/messaging/messaging-provider.registry";
import { DevelopmentMessagingProvider } from "../src/messaging/development-messaging.provider";
import { EvolutionMessagingProvider } from "../src/messaging/evolution/evolution-messaging.provider";
import { EvolutionClient } from "../src/messaging/evolution/evolution.client";
import { VoiceAudioTranscoderService } from "../src/messaging/media/voice-audio-transcoder.service";
import { MessagingMediaStorageService } from "../src/messaging/media/messaging-media-storage.service";
import {
  createServiceApplication,
  startServiceApplication as startSourceService,
} from "../src/service-composition/http-application";
import { createHmac } from "node:crypto";
import { PlanEntitlementService } from "../src/platform/plan-entitlement.service";
import { ConfigService } from "@nestjs/config";
import { RealtimeAuthService } from "../src/realtime/realtime-auth.service";
import {
  assertTicketsSchema,
  ticketsProfileStatements,
} from "../../scripts/architecture/tickets-db-profile.mjs";
import "reflect-metadata";
import assert from "node:assert/strict";
import { fork, type ChildProcess } from "node:child_process";
import { createRequire } from "node:module";
import { once } from "node:events";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import Redis from "ioredis";
import { setTimeout as delay } from "node:timers/promises";
import { JwtService } from "@nestjs/jwt";
import { PrismaClient } from "../src/generated/prisma";
import { seedTenantRoles } from "../src/platform/tenant-role-seed";
import { ControlEntitlementsService } from "../src/control/control-entitlements.service";
import { CONTROL_FEATURE_KEYS, CONTROL_LIMIT_KEYS } from "../src/control/control-policy";

@Module({
  imports: [PrismaModule, AuthCoreModule, RealtimeModule, QueueProducerModule],
  controllers: [TicketEventBridgeController, MessagesController],
  providers: [
    MessagesService,
    MessageMediaRecoveryService,
    MessagingOutboundService,
    MessagingOutboundWorker,
    MessagingProviderRegistry,
    DevelopmentMessagingProvider,
    EvolutionMessagingProvider,
    EvolutionClient,
    VoiceAudioTranscoderService,
    MessagingMediaStorageService,
  ],
})
class ChatContinuityProofModule {}
const load = createRequire(__filename);

function fixtureOnly() {
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  const url = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/trixus_test_architecture");
  assert.equal(process.env.REDIS_URL, "redis://127.0.0.1:6379/0");
}
async function child() {
  fixtureOnly();
  assert.equal(process.env.TRIXUS_JWT_PRIVATE_KEY, undefined);
  assert.equal(process.env.JWT_SECRET, undefined);
  assert.equal(process.env.JWT_REFRESH_SECRET, undefined);
  if (process.argv.includes("--transport")) {
    const app = await startSourceService(ChatContinuityProofModule, 0, "verifier", {
      bodyLimit: "100mb",
      urlencoded: true,
    });
    process.send?.({ url: await app.getUrl() });
    process.on("message", (value) => {
      if (value === "close") void app.close().then(() => process.disconnect());
    });
    return;
  }
  const folder = resolve(__dirname, "../dist-services/tickets");
  const { TicketsApiModule } = load(resolve(folder, "service-composition/tickets.module.js"));
  const { startServiceApplication } = load(
    resolve(folder, "service-composition/http-application.js"),
  );
  const app = await startServiceApplication(TicketsApiModule, 0, "verifier", {
    bodyLimit: "100mb",
    urlencoded: true,
  });
  process.send?.({ url: await app.getUrl() });
  process.on("message", (value) => {
    if (value === "close") void app.close().then(() => process.disconnect());
  });
}
async function main() {
  process.env.REDIS_URL = "redis://127.0.0.1:6379/0";
  fixtureOnly();
  const db = new PrismaClient();
  let runtime: PrismaClient | undefined;
  let profileRole: string | undefined;
  let runtimeUrl: string | undefined;
  const children: ChildProcess[] = [];
  let redis: Redis | undefined;
  const sockets: Array<{ disconnect(): void }> = [];
  const checks: string[] = [];
  const suffix = randomUUID();
  const bridgeSecret = randomUUID() + randomUUID();
  let bridgeUrl: string | undefined;
  const trigger = "architecture_ticket_" + suffix.replaceAll("-", "");
  let triggerInstalled = false;
  const timeoutTrigger = trigger + "_timeout";
  let timeoutTriggerInstalled = false;
  try {
    const [target] = await db.$queryRaw<
      Array<{ database: string; marker: string | null; server: string | null }>
    >`SELECT current_database() AS database, current_setting('trixus.architecture_disposable', true) AS marker, host(inet_server_addr()) AS server`;
    assert.equal(target.database, "trixus_test_architecture");
    assert.equal(target.server, "127.0.0.1");
    assert.match(process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN ?? "", /^[0-9a-f]{48}$/);
    assert.equal(target.marker, process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN);
    const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const privateKey = keys.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    const publicKey = keys.publicKey.export({ type: "spki", format: "pem" }).toString();
    const actor = await db.user.create({
      data: {
        email: `tickets-${suffix}@architecture.invalid`,
        name: "Synthetic ticket actor",
        passwordHash: "not-a-login-credential",
        platformRole: "ADMIN",
      },
    });
    async function fixture(tag: string, enableChat = false) {
      const tenant = await db.tenant.create({
        data: { slug: `tickets-${tag}-${suffix}`, name: "Synthetic tickets " + tag },
      });
      const roles = await seedTenantRoles(db as never, tenant.id);
      await new ControlEntitlementsService(db as never).save(
        tenant.id,
        {
          expectedRevision: 0,
          mode: "legacy",
          reason: "Disposable composition fixture",
          features: Object.fromEntries(
            CONTROL_FEATURE_KEYS.map((key) => [key, key !== "chat" || enableChat]),
          ),
          limits: Object.fromEntries(
            CONTROL_LIMIT_KEYS.map((key) => [key, key === "maxStorageBytes" ? 100_000_000 : 100]),
          ),
        },
        { userId: actor.id, platformRole: "ADMIN" } as never,
      );
      await db.tenantOnboarding.create({
        data: { tenantId: tenant.id, status: "COMPLETED", completedAt: new Date() },
      });
      const membership = await db.tenantMembership.create({
        data: { tenantId: tenant.id, userId: actor.id, roleId: roles.tenant_admin.id },
      });
      const session = await db.authSession.create({
        data: {
          tenantId: tenant.id,
          membershipId: membership.id,
          userId: actor.id,
          expiresAt: new Date(Date.now() + 900_000),
        },
      });
      const department = await db.department.findFirstOrThrow({ where: { tenantId: tenant.id } });
      await db.departmentMembership.create({
        data: { tenantId: tenant.id, departmentId: department.id, membershipId: membership.id },
      });
      const contact = await db.contact.create({
        data: {
          tenantId: tenant.id,
          name: "Synthetic requester",
          phone: "11999999999",
          normalizedPhone: "5511999999999",
        },
      });
      const token = await new JwtService().signAsync(
        {
          sub: actor.id,
          tenantId: tenant.id,
          membershipId: membership.id,
          roleId: roles.tenant_admin.id,
          roleKey: "tenant_admin",
          platformRole: "ADMIN",
          typ: "access",
          surface: "tenant",
          aud: "trixus-tenant",
          sid: session.id,
          iatMs: Date.now(),
        },
        { privateKey, algorithm: "RS256", issuer: "trixus-identity", expiresIn: "15m" },
      );
      return { tenant, membership, session, department, contact, token };
    }
    const a = await fixture("a"),
      b = await fixture("b"),
      chat = await fixture("chat", true);
    const chatConnection = await db.messagingConnection.create({
      data: {
        tenantId: chat.tenant.id,
        name: "Synthetic Chat",
        providerType: "DEVELOPMENT",
        status: "CONNECTED",
      },
    });
    const chatConversation = await db.conversation.create({
      data: {
        tenantId: chat.tenant.id,
        contactId: chat.contact.id,
        connectionId: chatConnection.id,
        status: "EM_ANDAMENTO",
        protocol: "CHAT-PROOF",
        assignedMembershipId: chat.membership.id,
      },
    });
    assertTicketsSchema(readFileSync(resolve(__dirname, "../prisma/schema.prisma"), "utf8"));
    profileRole = "trixus_tickets_" + randomUUID().replaceAll("-", "");
    const profilePassword = randomUUID() + randomUUID();
    await db.$executeRawUnsafe(
      `CREATE ROLE "${profileRole}" LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '${profilePassword}'`,
    );
    const profileSql = ticketsProfileStatements({
      role: profileRole,
      database: "trixus_test_architecture",
      acknowledgeTicketsAuthority: true,
    });
    const applyProfile = () =>
      db.$transaction(
        async (tx) => {
          for (const statement of profileSql) await tx.$executeRawUnsafe(statement);
        },
        { timeout: 30000 },
      );
    await db.$executeRaw`GRANT TEMP ON DATABASE trixus_test_architecture TO PUBLIC`;
    await assert.rejects(applyProfile(), /CREATE\/TEMP/);
    await db.$executeRaw`REVOKE TEMP ON DATABASE trixus_test_architecture FROM PUBLIC`;
    await applyProfile();
    await applyProfile();
    const targetUrl = new URL(process.env.DATABASE_URL!);
    targetUrl.username = profileRole;
    targetUrl.password = profilePassword;
    runtimeUrl = targetUrl.toString();
    const tracedRuntime = new PrismaClient({
      datasourceUrl: runtimeUrl,
      log: [{ emit: "event", level: "query" }],
    });
    tracedRuntime.$on("query", (event) => {
      if (
        ["department_memberships", "campaigns", "campaign_recipients"].some((table) =>
          event.query.includes('"' + table + '"'),
        )
      )
        process.stderr.write("SQL_PROJECTION_PROBE " + event.query + "\n");
    });
    runtime = tracedRuntime;
    const [identity] = await runtime.$queryRaw<
      Array<{ role: string }>
    >`SELECT current_user AS role`;
    assert.equal(identity.role, profileRole);
    checks.push(
      "dedicated non-admin NOINHERIT SQL role; unsafe PUBLIC TEMP preparation rejected; exact reviewed grants applied twice; child processes use this credential",
    );

    async function launch(transport = false, unavailableScanner = false) {
      const env: NodeJS.ProcessEnv = {
        ...process.env,
        ...(unavailableScanner ? { TRIXUS_ATTACHMENT_SCANNER_PORT: "1" } : {}),
        DATABASE_URL: transport ? process.env.DATABASE_URL : runtimeUrl,
        TRIXUS_TEST_DATABASE_URL: transport ? process.env.DATABASE_URL : runtimeUrl,
        TRIXUS_TICKET_EVENT_OUTBOX_ENABLED: "true",
        TRIXUS_TICKET_EVENT_BRIDGE_URL: bridgeUrl,
        TRIXUS_TICKET_EVENT_BRIDGE_SECRET: bridgeSecret,
        TRIXUS_QUEUE_ENABLED: transport ? "true" : "false",
        TRIXUS_QUEUE_WORKER_ENABLED: transport ? "true" : "false",
        TRIXUS_JWT_ASYMMETRIC_ENABLED: "true",
        TRIXUS_AUTH_TOKEN_ROLE: "verifier",
        TRIXUS_JWT_PUBLIC_KEY: publicKey,
        TRIXUS_READINESS_TIMEOUT_MS: "100",
        TRIXUS_REALTIME_ENABLED: "true",
        TRIXUS_REALTIME_REDIS_ADAPTER_ENABLED: "true",
        TRIXUS_STORAGE_LOCAL_PATH: "/tmp/trixus-ticket-composition-" + suffix,
        TRIXUS_MESSAGE_STORAGE_LOCAL_PATH: "/tmp/trixus-ticket-composition-" + suffix,
      };
      delete env.JWT_SECRET;
      delete env.JWT_REFRESH_SECRET;
      delete env.TRIXUS_JWT_PRIVATE_KEY;
      const worker = fork(__filename, ["--child", ...(transport ? ["--transport"] : [])], {
        env,
        stdio: ["ignore", "ignore", "inherit", "ipc"],
      });
      children.push(worker);
      const url = await Promise.race([
        once(worker, "message").then(([message]) => (message as { url: string }).url),
        once(worker, "exit").then(() => {
          throw new Error("Ticket process exited before readiness");
        }),
        new Promise<never>((_, reject) => {
          const timer = setTimeout(() => reject(new Error("Ticket boot timeout")), 20_000);
          timer.unref();
        }),
      ]);
      const ready = await fetch(url + "/api/health/ready");
      assert.equal(ready.status, 200);
      return url;
    }
    const authProbe = new RealtimeAuthService(
      new JwtService(),
      new ConfigService({
        TRIXUS_JWT_ASYMMETRIC_ENABLED: "true",
        TRIXUS_AUTH_TOKEN_ROLE: "verifier",
        TRIXUS_JWT_PUBLIC_KEY: publicKey,
      }),
      runtime as never,
    );
    await authProbe.authenticate(a.token);
    await new PlanEntitlementService(runtime as never).getUsage(a.tenant.id);
    const transport = await launch(true);
    bridgeUrl = transport;
    const first = await launch(),
      second = await launch();
    redis = new Redis(process.env.REDIS_URL!, { maxRetriesPerRequest: 1 });
    await redis.call("CLIENT", "PAUSE", "400", "ALL");
    assert.equal((await fetch(first + "/api/health/ready")).status, 503);
    await delay(500);
    assert.equal((await fetch(first + "/api/health/ready")).status, 200);
    checks.push(
      "live Redis command delay makes readiness 503 within its budget and recovers to 200",
    );
    const { io } = load("socket.io-client");
    async function connect(url: string, token: string) {
      const socket = io(url + "/realtime", {
        auth: { accessToken: token },
        transports: ["websocket"],
        reconnection: false,
        timeout: 5000,
      });
      sockets.push(socket);
      await Promise.race([
        once(socket, "realtime.ready"),
        once(socket, "realtime.auth_failed").then(([failure]) => {
          throw new Error("Socket auth rejected: " + JSON.stringify(failure));
        }),
        new Promise<never>((_, reject) => {
          const timer = setTimeout(() => reject(new Error("Socket ready timeout")), 10_000);
          timer.unref();
        }),
      ]);
      return socket;
    }
    const allowed = await connect(transport, a.token),
      other = await connect(transport, b.token);
    const chatSocket = await connect(transport, chat.token);
    const chatSocketId = chatSocket.id;
    const observed: unknown[] = [];
    other.on("ticket.created", (event: unknown) => observed.push(event));
    async function api(
      base: string,
      token: string | null,
      method: string,
      path: string,
      body?: unknown,
    ) {
      return fetch(base + "/api" + path, {
        method,
        headers: {
          ...(token ? { Authorization: "Bearer " + token } : {}),
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    }
    assert.equal((await api(second, null, "GET", "/tickets")).status, 401);
    const event = once(allowed, "ticket.created");
    const createdResponse = await api(second, a.token, "POST", "/tickets", {
      title: "Compiled ticket " + suffix,
      descriptionHtml: "<p>" + "x".repeat(1_100_000) + "</p>",
      departmentId: a.department.id,
      requesterContactId: a.contact.id,
    });
    assert.equal(createdResponse.status, 201, await createdResponse.clone().text());
    const created = (await createdResponse.json()) as { id: string; protocol: string };
    assert.match(created.protocol, /^\d{6}$/);
    const [notification] = await Promise.race([
      event,
      new Promise<never>((_, reject) => {
        const timer = setTimeout(
          () => reject(new Error("Cross-process ticket event missing")),
          5000,
        );
        timer.unref();
      }),
    ]);
    assert.equal(notification.data.ticketId, created.id);
    assert.equal(observed.length, 0);
    checks.push(
      "compiled passive API accepts >1MB through unchanged HTTP policy; event crosses two independent OS processes and Redis; other tenant receives none",
    );
    const createCommand = {
      idempotencyKey: randomUUID(),
      title: "Idempotent " + suffix,
      descriptionHtml: "<p>Same intent across two processes</p>",
      departmentId: a.department.id,
    };
    const concurrent = await Promise.all([
      api(first, a.token, "POST", "/tickets", createCommand),
      api(second, a.token, "POST", "/tickets", createCommand),
    ]);
    for (const response of concurrent)
      assert.equal(response.status, 201, await response.clone().text());
    const results = (await Promise.all(concurrent.map((response) => response.json()))) as Array<{
      id: string;
    }>;
    assert.equal(results[0].id, results[1].id);
    assert.equal(
      await db.ticket.count({ where: { tenantId: a.tenant.id, title: createCommand.title } }),
      1,
    );
    assert.equal(
      await db.ticketHistory.count({ where: { ticketId: results[0].id, event: "ticket.created" } }),
      1,
    );
    const recovery = await api(
      second,
      a.token,
      "GET",
      `/tickets/create-commands/${createCommand.idempotencyKey}`,
    );
    assert.equal(recovery.status, 200);
    const recovered = (await recovery.json()) as { status: string; ticket: { id: string } };
    assert.equal(recovered.status, "committed");
    assert.equal(recovered.ticket.id, results[0].id);
    const foreignRecovery = await api(
      second,
      b.token,
      "GET",
      `/tickets/create-commands/${createCommand.idempotencyKey}`,
    );
    assert.deepEqual(await foreignRecovery.json(), { status: "pending" });
    const replay = await api(second, a.token, "POST", "/tickets", createCommand);
    assert.equal(replay.status, 201);
    assert.equal(((await replay.json()) as { id: string }).id, results[0].id);
    assert.equal(
      (await api(first, a.token, "POST", "/tickets", { ...createCommand, title: "Changed intent" }))
        .status,
      409,
    );
    checks.push(
      "same-key race across two compiled processes creates exactly one ticket/history; repeated command resolves persisted result; changed payload is 409",
    );
    async function expectHttp(
      method: string,
      path: string,
      body: unknown,
      expected = method === "POST" ? 201 : 200,
      token = a.token,
    ) {
      const response = await api(second, token, method, path, body);
      assert.equal(
        response.status,
        expected,
        method + " " + path + ": " + (await response.clone().text()),
      );
      return response;
    }
    const workflowId = results[0].id;
    await expectHttp("GET", "/tickets/summary", undefined);
    await expectHttp("PATCH", `/tickets/${workflowId}`, {
      title: "Workflow proof",
      descriptionHtml: "<p>Rich <strong>text</strong></p>",
      priority: "ALTA",
    });
    await expectHttp("PATCH", `/tickets/${workflowId}/status`, { status: "NA_FILA" });
    await expectHttp("PATCH", `/tickets/${workflowId}/department`, {
      departmentId: a.department.id,
    });
    await expectHttp("PATCH", `/tickets/${workflowId}/assignee`, {
      assignedMembershipId: a.membership.id,
    });
    const note = await expectHttp("POST", `/tickets/${workflowId}/comments`, {
      bodyHtml: "<p>Original note</p>",
    });
    const noteId = ((await note.json()) as { id: string }).id;
    await expectHttp("PATCH", `/tickets/${workflowId}/comments/${noteId}`, {
      bodyHtml: "<p>Updated note</p>",
    });
    await expectHttp("GET", `/tickets/${workflowId}/comments`, undefined);
    await expectHttp("POST", `/tickets/${workflowId}/actions/respond`, {
      bodyHtml: "<p>Response</p>",
    });
    await expectHttp("POST", `/tickets/${workflowId}/actions/transfer`, {
      bodyHtml: "<p>Transfer</p>",
      departmentId: a.department.id,
      assignedMembershipId: a.membership.id,
    });
    const approvalResponse = await expectHttp(
      "POST",
      `/tickets/${workflowId}/actions/request-approval`,
      { bodyHtml: "<p>Approval</p>", approverMembershipId: a.membership.id },
    );
    const approvalId = ((await approvalResponse.json()) as { approval: { id: string } }).approval
      .id;
    await expectHttp("GET", `/tickets/${workflowId}/approvals`, undefined);
    await expectHttp("POST", `/tickets/${workflowId}/approvals/${approvalId}/decision`, {
      decision: "APPROVED",
    });
    await expectHttp("POST", `/tickets/${workflowId}/actions/solve`, { bodyHtml: "<p>Solved</p>" });
    await expectHttp("POST", `/tickets/${workflowId}/actions/cancel`, {
      bodyHtml: "<p>Cancelled</p>",
    });
    checks.push(
      "restricted SQL HTTP workflow: summary, rich-text update, status, department, assignee, comment create/edit/list, respond, transfer, approval request/list/decision, solve and cancel",
    );
    await db.$executeRawUnsafe(
      `CREATE FUNCTION "${timeoutTrigger}"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."tenantId" = '${a.tenant.id}' AND NEW.event = 'ticket.created' THEN PERFORM pg_sleep(0.3); END IF; RETURN NEW; END $$`,
    );
    await db.$executeRawUnsafe(
      `CREATE TRIGGER "${timeoutTrigger}" BEFORE INSERT ON ticket_history FOR EACH ROW EXECUTE FUNCTION "${timeoutTrigger}"()`,
    );
    timeoutTriggerInstalled = true;
    const timedCommand = {
      ...createCommand,
      title: "Timed out " + suffix,
      idempotencyKey: randomUUID(),
    };
    await assert.rejects(
      fetch(second + "/api/tickets", {
        method: "POST",
        headers: { Authorization: "Bearer " + a.token, "Content-Type": "application/json" },
        body: JSON.stringify(timedCommand),
        signal: AbortSignal.timeout(80),
      }),
    );
    let timedReceipt: { payload: unknown } | null = null;
    for (let attempt = 0; attempt < 40 && !timedReceipt; attempt++) {
      timedReceipt = await db.outboxEvent.findUnique({
        where: {
          tenantId_type_aggregateId: {
            tenantId: a.tenant.id,
            type: "ticket.create.receipt.v1",
            aggregateId: "tickets:create:" + timedCommand.idempotencyKey,
          },
        },
      });
      if (!timedReceipt) await delay(25);
    }
    assert.ok(
      timedReceipt,
      "The cancelled client request must leave its committed result traceable",
    );
    const timedReplay = await api(first, a.token, "POST", "/tickets", timedCommand);
    assert.equal(timedReplay.status, 201, await timedReplay.clone().text());
    assert.equal(
      ((await timedReplay.json()) as { id: string }).id,
      (timedReceipt.payload as { ticketId: string }).ticketId,
    );
    assert.equal(
      await db.ticket.count({ where: { tenantId: a.tenant.id, title: timedCommand.title } }),
      1,
    );
    await db.$executeRawUnsafe(`DROP TRIGGER "${timeoutTrigger}" ON ticket_history`);
    timeoutTriggerInstalled = false;
    await db.$executeRawUnsafe(`DROP FUNCTION "${timeoutTrigger}"()`);
    checks.push(
      "real HTTP client timeout before the delayed PostgreSQL commit; receipt survives and retry on the other process returns the single persisted ticket",
    );
    const createdIntent = await db.outboxEvent.findFirstOrThrow({
      where: {
        tenantId: a.tenant.id,
        type: "ticket.event.publish.requested",
        payload: { path: ["input", "ticketId"], equals: created.id },
      },
    });
    assert.equal(createdIntent.status, "PROCESSED");
    const bridgeBody = { version: 1, eventId: createdIntent.id, intent: createdIntent.payload };
    const nonce = randomUUID(),
      timestamp = String(Date.now()),
      serialized = JSON.stringify(bridgeBody);
    const signedHeaders = {
      "content-type": "application/json",
      "x-trixus-nonce": nonce,
      "x-trixus-time": timestamp,
      "x-trixus-signature": createHmac("sha256", bridgeSecret)
        .update(timestamp + "." + nonce + "." + serialized)
        .digest("hex"),
    };
    assert.equal(
      (
        await fetch(transport + "/api/internal/ticket-events", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: serialized,
        })
      ).status,
      401,
    );
    assert.equal(
      (
        await fetch(transport + "/api/internal/ticket-events", {
          method: "POST",
          headers: signedHeaders,
          body: serialized,
        })
      ).status,
      201,
    );
    assert.equal(
      (
        await fetch(transport + "/api/internal/ticket-events", {
          method: "POST",
          headers: signedHeaders,
          body: serialized,
        })
      ).status,
      409,
    );
    checks.push(
      "persisted event and HMAC-authenticated Chat bridge acknowledged; unsigned request rejected and replay blocked by shared Redis nonce",
    );
    assert.equal((await api(first, a.token, "GET", "/tickets/" + created.id)).status, 200);
    assert.equal((await api(first, b.token, "GET", "/tickets/" + created.id)).status, 404);
    const pdf = Buffer.from("%PDF-1.7\nsynthetic proof");
    const uploaded = await fetch(second + "/api/tickets/" + created.id + "/attachments", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + a.token,
        "Content-Type": "application/pdf",
        "X-File-Name": "proof.pdf",
        "X-File-Size": String(pdf.length),
      },
      body: pdf,
    });
    assert.equal(uploaded.status, 201, await uploaded.clone().text());
    const attachment = (await uploaded.json()) as { id: string };
    const downloaded = await api(
      first,
      a.token,
      "GET",
      `/tickets/${created.id}/attachments/${attachment.id}/download`,
    );
    assert.equal(downloaded.status, 200);
    assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), pdf);
    checks.push(
      "raw upload and shared local storage download work across API processes; tenant reads isolated",
    );
    assert.equal((await api(first, a.token, "GET", "/tickets")).status, 200);
    assert.equal(
      (await api(first, a.token, "GET", `/tickets/${created.id}/attachments`)).status,
      200,
    );
    const inline = await api(
      first,
      a.token,
      "GET",
      `/tickets/${created.id}/attachments/${attachment.id}/inline`,
    );
    assert.equal(inline.status, 200);
    assert.deepEqual(Buffer.from(await inline.arrayBuffer()), pdf);
    assert.match(inline.headers.get("content-disposition") ?? "", /^inline/);
    assert.equal(inline.headers.get("cache-control"), "private, no-store");

    const metadata = await db.ticketAttachment.findUniqueOrThrow({ where: { id: attachment.id } });
    assert.equal(metadata.scanStatus, "CLEAN");
    const filePath = resolve("/tmp/trixus-ticket-composition-" + suffix, metadata.objectKey);
    writeFileSync(filePath, Buffer.from("%PDF-1.7\ntampered bytes"));
    assert.equal(
      (
        await api(
          first,
          a.token,
          "GET",
          `/tickets/${created.id}/attachments/${attachment.id}/download`,
        )
      ).status,
      409,
    );
    writeFileSync(filePath, pdf);
    await db.ticketAttachment.update({
      where: { id: attachment.id },
      data: { scanStatus: "NOT_SCANNED" },
    });
    assert.equal(
      (
        await api(
          first,
          a.token,
          "GET",
          `/tickets/${created.id}/attachments/${attachment.id}/download`,
        )
      ).status,
      403,
    );
    await db.ticketAttachment.update({
      where: { id: attachment.id },
      data: { scanStatus: "CLEAN" },
    });
    assert.equal(
      (
        await api(
          first,
          b.token,
          "GET",
          `/tickets/${created.id}/attachments/${attachment.id}/download`,
        )
      ).status,
      404,
    );
    const eicarBytes = Buffer.from(
      "X5O!P%@AP[4\\PZX54(P^)7CC)7}$" + "EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*",
    );
    const infectedUpload = await fetch(second + `/api/tickets/${created.id}/attachments`, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + a.token,
        "Content-Type": "text/plain",
        "X-File-Name": "synthetic-infected.txt",
        "X-File-Size": String(eicarBytes.length),
      },
      body: eicarBytes,
    });
    assert.equal(infectedUpload.status, 422, await infectedUpload.clone().text());
    assert.equal(
      await db.ticketAttachment.count({
        where: { ticketId: created.id, status: "READY", scanStatus: { not: "CLEAN" } },
      }),
      0,
    );
    const scannerDownApi = await launch(false, true);
    assert.equal((await api(scannerDownApi, a.token, "GET", "/tickets/" + created.id)).status, 200);
    const uninspectedUpload = await fetch(
      scannerDownApi + `/api/tickets/${created.id}/attachments`,
      {
        method: "POST",
        headers: {
          Authorization: "Bearer " + a.token,
          "Content-Type": "application/pdf",
          "X-File-Name": "clean-engine-down.pdf",
          "X-File-Size": String(pdf.length),
        },
        body: pdf,
      },
    );
    assert.equal(uninspectedUpload.status, 503, await uninspectedUpload.clone().text());
    assert.equal(
      await db.ticketAttachment.count({
        where: { ticketId: created.id, status: "READY", scanStatus: { not: "CLEAN" } },
      }),
      0,
    );
    checks.push(
      "real ClamAV clean upload and checksum-bound download; EICAR upload rejected; scanner outage blocks bytes while Ticket HTTP queries remain available; uninspected/tampered/foreign download denied",
    );
    const largePdf = Buffer.alloc(10 * 1024 * 1024, 32);
    largePdf.write("%PDF-1.7\n% synthetic maximum-size fixture\n");
    const maxUpload = await fetch(second + `/api/tickets/${created.id}/attachments`, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + a.token,
        "Content-Type": "application/pdf",
        "X-File-Name": "maximum.pdf",
        "X-File-Size": String(largePdf.length),
      },
      body: largePdf,
    });
    assert.equal(maxUpload.status, 201, await maxUpload.clone().text());
    const maxAttachment = (await maxUpload.json()) as { id: string };
    const maxDownload = await api(
      first,
      a.token,
      "GET",
      `/tickets/${created.id}/attachments/${maxAttachment.id}/download`,
    );
    assert.equal(maxDownload.status, 200);
    assert.deepEqual(Buffer.from(await maxDownload.arrayBuffer()), largePdf);
    const oversize = await fetch(second + `/api/tickets/${created.id}/attachments`, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + a.token,
        "Content-Type": "application/pdf",
        "X-File-Name": "over-limit.pdf",
        "X-File-Size": String(largePdf.length + 1),
      },
      body: largePdf,
    });
    assert.equal(oversize.status, 413, await oversize.clone().text());
    checks.push(
      "actual 10 MiB upload, real scanner and cross-process byte-exact download; declared 10 MiB+1 rejected by unchanged file limit",
    );
    const attachmentRemoval = await api(
      first,
      a.token,
      "DELETE",
      `/tickets/${created.id}/attachments/${attachment.id}`,
    );
    assert.equal(attachmentRemoval.status, 200, await attachmentRemoval.clone().text());
    const individualCleanup = await db.outboxEvent.findUniqueOrThrow({
      where: {
        tenantId_type_aggregateId: {
          tenantId: a.tenant.id,
          type: "ticket.attachments.cleanup.requested",
          aggregateId: `tickets:attachment:${attachment.id}`,
        },
      },
    });
    assert.equal(individualCleanup.status, "PROCESSED");
    const deletedAttachment = await db.ticketAttachment.findUniqueOrThrow({
      where: { id: attachment.id },
    });
    assert.equal(deletedAttachment.status, "DELETED");
    assert.equal(
      existsSync(resolve("/tmp/trixus-ticket-composition-" + suffix, deletedAttachment.objectKey)),
      false,
    );
    const uploadedAgain = await fetch(second + "/api/tickets/" + created.id + "/attachments", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + a.token,
        "Content-Type": "application/pdf",
        "X-File-Name": "proof.pdf",
        "X-File-Size": String(pdf.length),
      },
      body: pdf,
    });
    assert.equal(uploadedAgain.status, 201, await uploadedAgain.clone().text());
    attachment.id = ((await uploadedAgain.json()) as { id: string }).id;
    checks.push(
      "individual attachment deletion atomically records cleanup/history and actually removes the file through the passive processor",
    );
    await db.$executeRawUnsafe(
      `CREATE FUNCTION "${trigger}"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."tenantId" = '${a.tenant.id}' THEN RAISE EXCEPTION 'synthetic ticket history fault'; END IF; RETURN NEW; END $$`,
    );
    await db.$executeRawUnsafe(
      `CREATE TRIGGER "${trigger}" BEFORE INSERT ON "ticket_history" FOR EACH ROW EXECUTE FUNCTION "${trigger}"()`,
    );
    triggerInstalled = true;
    assert.equal(
      (
        await api(second, a.token, "PATCH", `/tickets/${created.id}/status`, {
          status: "EM_EXECUCAO",
        })
      ).status,
      500,
    );
    assert.equal((await db.ticket.findUniqueOrThrow({ where: { id: created.id } })).status, "NOVO");
    await db.$executeRawUnsafe(`DROP TRIGGER "${trigger}" ON "ticket_history"`);
    triggerInstalled = false;
    await db.$executeRawUnsafe(`DROP FUNCTION "${trigger}"()`);
    checks.push(
      "real PostgreSQL history failure rolls back ticket status through the extracted API",
    );
    const stored = await db.ticketAttachment.findUniqueOrThrow({ where: { id: attachment.id } });
    const objectPath = resolve("/tmp/trixus-ticket-composition-" + suffix, stored.objectKey);
    assert.equal(existsSync(objectPath), true);
    const previewResponse = await api(
      second,
      a.token,
      "GET",
      `/tickets/${created.id}/deletion-preview`,
    );
    assert.equal(previewResponse.status, 200);
    const preview = (await previewResponse.json()) as { snapshotToken: string };
    const removal = await api(second, a.token, "DELETE", `/tickets/${created.id}`, {
      snapshotToken: preview.snapshotToken,
    });
    assert.equal(removal.status, 200);
    assert.deepEqual(await removal.json(), { status: "deleted", cleanup: "completed" });
    assert.equal(await db.ticket.count({ where: { id: created.id } }), 0);
    assert.equal(existsSync(objectPath), false);
    const cleanup = await db.outboxEvent.findFirstOrThrow({
      where: { aggregateId: created.id, type: "ticket.attachments.cleanup.requested" },
    });
    assert.equal(cleanup.status, "PROCESSED");
    checks.push(
      "confirmed deletion commits a durable cleanup event and passive processor removes actual file immediately, without polling",
    );
    const customer = await db.customer.create({
      data: { tenantId: a.tenant.id, name: "Portal client" },
    });
    const secondCustomer = await db.customer.create({
      data: { tenantId: a.tenant.id, name: "Other Portal client" },
    });
    const branch = await db.customerBranch.create({
      data: {
        tenantId: a.tenant.id,
        customerId: customer.id,
        name: "Matriz",
        city: "Ensaio",
        state: "SP",
      },
    });
    const otherBranch = await db.customerBranch.create({
      data: {
        tenantId: a.tenant.id,
        customerId: secondCustomer.id,
        name: "Matriz",
        city: "Ensaio",
        state: "SP",
      },
    });
    const deptA = await db.customerDepartment.create({
      data: { tenantId: a.tenant.id, customerId: customer.id, name: "Departamento A" },
    });
    const deptB = await db.customerDepartment.create({
      data: { tenantId: a.tenant.id, customerId: customer.id, name: "Departamento B" },
    });
    const foreignDept = await db.customerDepartment.create({
      data: { tenantId: a.tenant.id, customerId: secondCustomer.id, name: "Departamento externo" },
    });
    const inactiveDept = await db.customerDepartment.create({
      data: { tenantId: a.tenant.id, customerId: customer.id, name: "Inativo", active: false },
    });
    const portalRole = await db.role.upsert({
      where: { tenantId_key: { tenantId: a.tenant.id, key: "customer_portal" } },
      create: { tenantId: a.tenant.id, key: "customer_portal", name: "Portal", system: true },
      update: {},
    });
    await db.rolePermission.createMany({
      data: ["tickets.read", "tickets.create", "tickets.update"].map((permissionId) => ({
        roleId: portalRole.id,
        permissionId,
      })),
      skipDuplicates: true,
    });
    async function portalFixture(
      profile: "FULL_ACCESS" | "MANAGER" | "COLLABORATOR",
      otherClient = false,
    ) {
      const customerId = otherClient ? secondCustomer.id : customer.id;
      const contact = await db.contact.create({
        data: {
          tenantId: a.tenant.id,
          customerId,
          name: "Portal " + profile,
          phone: "5511" + Math.random().toString().slice(2, 11),
          normalizedPhone: randomUUID(),
        },
      });
      const access = await db.customerPortalAccess.create({
        data: {
          tenantId: a.tenant.id,
          customerId,
          contactId: contact.id,
          userId: actor.id,
          membershipId: a.membership.id,
          login: actor.email,
          accessProfile: profile,
          branchId: otherClient ? otherBranch.id : branch.id,
          departmentId: profile === "FULL_ACCESS" ? null : deptA.id,
        },
      });
      const session = await db.authSession.create({
        data: {
          userId: actor.id,
          tenantId: a.tenant.id,
          membershipId: a.membership.id,
          portalAccessId: access.id,
          expiresAt: new Date(Date.now() + 600000),
        },
      });
      const token = await new JwtService().signAsync(
        {
          sub: actor.id,
          tenantId: a.tenant.id,
          membershipId: a.membership.id,
          roleId: portalRole.id,
          roleKey: "customer_portal",
          platformRole: "ADMIN",
          typ: "access",
          surface: "tenant",
          aud: "trixus-tenant",
          sid: session.id,
          portalAccessId: access.id,
          iatMs: Date.now(),
        },
        { privateKey, algorithm: "RS256", issuer: "trixus-identity", expiresIn: "15m" },
      );
      return { token, access, contact };
    }
    const full = await portalFixture("FULL_ACCESS"),
      manager = await portalFixture("MANAGER"),
      collaborator = await portalFixture("COLLABORATOR"),
      otherClient = await portalFixture("FULL_ACCESS", true);
    const fullContextResponse = await api(
      first,
      full.token,
      "GET",
      "/tickets/portal/create-context",
    );
    assert.equal(fullContextResponse.status, 200, await fullContextResponse.clone().text());
    const fullContext = (await fullContextResponse.json()) as {
      department: unknown;
      departments: Array<{ id: string }>;
    };
    assert.equal(fullContext.department, null);
    assert.deepEqual(
      fullContext.departments.map((department) => department.id).sort(),
      [deptA.id, deptB.id].sort(),
    );
    async function portalCreate(token: string, customerDepartmentId: string) {
      const response = await api(second, token, "POST", "/tickets", {
        title: "Portal " + randomUUID(),
        descriptionHtml: "<p>Portal matrix</p>",
        customerDepartmentId,
        idempotencyKey: randomUUID(),
      });
      assert.equal(response.status, 201, await response.clone().text());
      return (await response.json()) as { id: string; customerDepartment: { id: string } };
    }
    const fullA = await portalCreate(full.token, deptA.id),
      fullB = await portalCreate(full.token, deptB.id),
      own = await portalCreate(collaborator.token, deptB.id);
    assert.equal(fullB.customerDepartment.id, deptB.id);
    assert.equal(own.customerDepartment.id, deptA.id);
    for (const invalid of [foreignDept.id, inactiveDept.id]) {
      assert.equal(
        (
          await api(second, full.token, "POST", "/tickets", {
            title: "Invalid selection",
            descriptionHtml: "<p>Invalid</p>",
            customerDepartmentId: invalid,
            idempotencyKey: randomUUID(),
          })
        ).status,
        403,
      );
    }
    const visibility = [
      [full.token, fullA.id, 200],
      [full.token, fullB.id, 200],
      [full.token, own.id, 200],
      [manager.token, fullA.id, 200],
      [manager.token, fullB.id, 404],
      [manager.token, own.id, 200],
      [collaborator.token, own.id, 200],
      [collaborator.token, fullA.id, 404],
      [collaborator.token, fullB.id, 404],
      [otherClient.token, fullA.id, 404],
      [otherClient.token, fullB.id, 404],
    ] as const;
    for (const [token, id, expected] of visibility) {
      assert.equal((await api(first, token, "GET", "/tickets/" + id)).status, expected);
      assert.equal(
        (
          await api(second, token, "POST", `/tickets/${id}/comments`, {
            bodyHtml: "<p>Portal interaction</p>",
          })
        ).status,
        expected === 200 ? 201 : expected,
      );
    }
    await expectHttp("GET", "/tickets/portal/dashboard", undefined, 200, full.token);
    await expectHttp("POST", `/tickets/${fullA.id}/actions/solve`, {
      bodyHtml: "<p>Portal solution</p>",
    });
    await expectHttp(
      "POST",
      `/tickets/${fullA.id}/actions/validate-solution`,
      { decision: "APPROVED" },
      201,
      full.token,
    );
    const technicalConnection = await db.messagingConnection.create({
      data: {
        tenantId: a.tenant.id,
        name: "Technical synthetic instance",
        providerType: "EVOLUTION",
        status: "CONNECTED",
        serviceEnabled: true,
        externalReference: "synthetic-never-send-" + suffix,
      },
    });
    const technicalContact = await db.contact.create({
      data: {
        tenantId: a.tenant.id,
        customerId: customer.id,
        customerDepartmentId: deptA.id,
        customerBranchId: branch.id,
        name: "Technical Portal recipient",
        phone: "11999999998",
        normalizedPhone: "5511999999998",
        instance: technicalConnection.id,
        instanceIds: [technicalConnection.id],
      },
    });
    const portalInput = {
      contactId: technicalContact.id,
      login: "technical-" + suffix.slice(0, 8),
      accessProfile: "MANAGER",
      customerDepartmentId: deptA.id,
      customerBranchId: branch.id,
    };
    const linked = await expectHttp(
      "POST",
      `/tickets/portal/customers/${customer.id}/users`,
      portalInput,
    );
    const linkResult = (await linked.json()) as {
      delivery: { queued: boolean; delivered: boolean; messageId: string; conversationId: string };
    };
    assert.equal(linkResult.delivery.queued, true);
    assert.equal(linkResult.delivery.delivered, false);
    const technicalMessage = await db.message.findUniqueOrThrow({
      where: { id: linkResult.delivery.messageId },
    });
    assert.equal(technicalMessage.status, "QUEUED");
    assert.equal(technicalMessage.connectionId, technicalConnection.id);
    assert.equal(
      (
        await db.conversation.findUniqueOrThrow({
          where: { id: linkResult.delivery.conversationId },
        })
      ).status,
      "FECHADA",
    );
    assert.equal(
      (await new PlanEntitlementService(db as never).getEntitlements(a.tenant.id)).features.chat,
      false,
    );
    await expectHttp("GET", `/tickets/portal/customers/${customer.id}/users`, undefined);
    await expectHttp(
      "PATCH",
      `/tickets/portal/customers/${customer.id}/users/${technicalContact.id}`,
      { ...portalInput, contactId: undefined, login: portalInput.login + "-updated" },
    );
    await expectHttp("POST", `/tickets/portal/contacts/${technicalContact.id}/invitations`, {
      customerId: customer.id,
    });
    await expectHttp(
      "DELETE",
      `/tickets/portal/customers/${customer.id}/users/${technicalContact.id}`,
      undefined,
    );
    assert.equal(
      (await api(first, b.token, "GET", `/tickets/portal/customers/${customer.id}/users`)).status,
      404,
    );
    checks.push(
      "Portal dashboard and customer solution validation; technical WhatsApp invitation with Chat disabled is durably QUEUED (not delivered), only own-tenant connected contact instance chosen; Portal binding list/update/invite/revoke and foreign customer rejection",
    );
    await db.customerPortalAccess.update({
      where: { id: full.access.id },
      data: { active: false, revokedAt: new Date() },
    });
    assert.equal((await api(first, full.token, "GET", "/tickets/" + fullA.id)).status, 401);
    assert.equal(
      (await api(first, otherClient.token, "GET", "/tickets/portal/create-context")).status,
      200,
    );
    assert.equal((await api(first, a.token, "GET", "/tickets/" + fullA.id)).status, 200);
    checks.push(
      "real HTTP Portal Full chooses own active department without lotação; Manager/Collaborator retain assigned department; 11 visibility and interaction cases; independent customer bindings/revocation; internal tenant-wide access preserved",
    );
    const guardMatrix = [
      ...readFileSync(resolve(__dirname, "../src/tickets/tickets.controller.ts"), "utf8").matchAll(
        /@(Get|Post|Patch|Delete)\((?:"([^"]*)")?\)/g,
      ),
    ].map((match) => ({
      method: match[1].toUpperCase(),
      path: "/tickets" + (match[2] ? "/" + match[2] : ""),
    }));
    assert.equal(guardMatrix.length, 34);
    const deniedRole = await db.role.create({
      data: { tenantId: a.tenant.id, key: "no-ticket-rights-" + suffix, name: "No Ticket rights" },
    });
    const deniedActor = await db.user.create({
      data: {
        email: `denied-${suffix}@architecture.invalid`,
        name: "Denied synthetic actor",
        passwordHash: "not-login",
      },
    });
    const deniedMember = await db.tenantMembership.create({
      data: { tenantId: a.tenant.id, userId: deniedActor.id, roleId: deniedRole.id },
    });
    const deniedSession = await db.authSession.create({
      data: {
        tenantId: a.tenant.id,
        userId: deniedActor.id,
        membershipId: deniedMember.id,
        expiresAt: new Date(Date.now() + 900000),
      },
    });
    const deniedToken = await new JwtService().signAsync(
      {
        sub: deniedActor.id,
        tenantId: a.tenant.id,
        membershipId: deniedMember.id,
        roleId: deniedRole.id,
        roleKey: deniedRole.key,
        typ: "access",
        surface: "tenant",
        aud: "trixus-tenant",
        sid: deniedSession.id,
        iatMs: Date.now(),
      },
      { privateKey, algorithm: "RS256", issuer: "trixus-identity", expiresIn: "15m" },
    );
    const matrixPath = (path: string) =>
      path
        .replace(/:customerId/g, customer.id)
        .replace(/:contactId/g, technicalContact.id)
        .replace(/:commentId/g, noteId)
        .replace(/:approvalId/g, approvalId)
        .replace(/:attachmentId/g, attachment.id)
        .replace(/:key/g, createCommand.idempotencyKey)
        .replace(/:id/g, workflowId);
    for (const route of guardMatrix) {
      assert.equal(
        (
          await api(
            first,
            null,
            route.method,
            matrixPath(route.path),
            route.method === "GET" ? undefined : {},
          )
        ).status,
        401,
        "anonymous " + route.path,
      );
      assert.equal(
        (
          await api(
            first,
            deniedToken,
            route.method,
            matrixPath(route.path),
            route.method === "GET" ? undefined : {},
          )
        ).status,
        403,
        "permission " + route.path,
      );
    }
    await db.tenant.update({
      where: { id: a.tenant.id },
      data: { featureOverrides: { chat: false, tickets: false } },
    });
    assert.equal((await api(first, a.token, "GET", "/tickets")).status, 403);
    await db.authSession.update({ where: { id: b.session.id }, data: { revokedAt: new Date() } });
    assert.equal((await api(first, b.token, "GET", "/tickets")).status, 401);
    for (const route of guardMatrix) {
      const body = route.method === "GET" ? undefined : {};
      assert.equal(
        (await api(first, a.token, route.method, matrixPath(route.path), body)).status,
        403,
        "module-off " + route.path,
      );
      assert.equal(
        (await api(first, b.token, route.method, matrixPath(route.path), body)).status,
        401,
        "revoked " + route.path,
      );
    }
    checks.push(
      "all 34 inventoried Ticket/Portal routes exercised over real HTTP for anonymous, no-permission, module-disabled and revoked-session rejection (136 guard negatives)",
    );

    checks.push(
      "disabled module and revoked persisted session rejected; Chat remains disabled throughout proof",
    );
    assert.equal(await redis.exists(`trixus:presence:${a.tenant.id}:${a.membership.id}`), 1);
    const firstExit = once(children[1], "exit");
    children[1].send("close");
    const [code] = await Promise.race([
      firstExit,
      delay(5000).then(() => {
        throw new Error("Ticket process did not drain");
      }),
    ]);
    assert.equal(code, 0);
    assert.equal(chatSocket.connected, true);
    assert.equal(chatSocket.id, chatSocketId);
    assert.equal(children[0].exitCode, null);
    const chatMessage = await api(
      transport,
      chat.token,
      "POST",
      `/conversations/${chatConversation.id}/messages`,
      { content: "Chat continues during Tickets shutdown", clientMessageId: randomUUID() },
    );
    assert.equal(chatMessage.status, 201, await chatMessage.clone().text());
    const sent = (await chatMessage.json()) as { id: string };
    for (let attempt = 0; attempt < 100; attempt++) {
      const message = await db.message.findUniqueOrThrow({ where: { id: sent.id } });
      if (message.status === "SENT") break;
      await delay(50);
    }
    const deliveredMessage = await db.message.findUniqueOrThrow({ where: { id: sent.id } });
    assert.equal(deliveredMessage.status, "SENT");
    assert.match(deliveredMessage.providerMessageId ?? "", /^dev_/);
    assert.equal(
      (await db.conversation.findUniqueOrThrow({ where: { id: chatConversation.id } })).status,
      "EM_ANDAMENTO",
    );
    const restarted = await launch();
    assert.equal((await fetch(restarted + "/api/health/ready")).status, 200);
    assert.equal(chatSocket.connected, true);
    assert.equal(chatSocket.id, chatSocketId);
    checks.push(
      "Tickets API stopped/restarted while separate real Chat controller, outbound service, BullMQ worker, Redis and development provider persisted/sent a message in the same ongoing conversation and retained the same socket; no live WhatsApp delivery claim",
    );
    const transportExit = once(children[0], "exit");
    children[0].send("close");
    const [transportCode] = await Promise.race([
      transportExit,
      delay(5000).then(() => {
        throw Error("Chat transport shutdown timeout");
      }),
    ]);
    assert.equal(transportCode, 0);
    const clientsAfterShutdown = (await redis.client("LIST")) as string;
    assert.equal(clientsAfterShutdown.includes("name=trixus-outbound-queue"), false);
    assert.equal(clientsAfterShutdown.includes("name=trixus-outbound-worker"), false);
    checks.push(
      "normal Chat harness shutdown drains BullMQ and releases its owned IORedis clients within the unchanged five-second budget",
    );
    assert.equal(await redis.exists(`trixus:presence:${a.tenant.id}:${a.membership.id}`), 0);
    assert.equal(await redis.exists(`trixus:presence:${chat.tenant.id}:${chat.membership.id}`), 0);
    for (const query of [
      'UPDATE users SET "passwordHash" = "passwordHash" WHERE false',
      'INSERT INTO auth_sessions (id, "userId", "expiresAt", "updatedAt") VALUES (\'forbidden\', \'forbidden\', now(), now())',
      "DELETE FROM auth_sessions WHERE false",
      "UPDATE customers SET name = name WHERE false",
      "UPDATE tenants SET name = name WHERE false",
      "UPDATE messages SET content = content WHERE false",
      "UPDATE conversations SET status = status WHERE false",
      "UPDATE ticket_history SET event = event WHERE false",
      "DELETE FROM outbox_events WHERE false",
      "SELECT * FROM commercial_contracts LIMIT 0",
      "CREATE TABLE architecture_tickets_forbidden (id text)",
      "CREATE ROLE architecture_tickets_forbidden",
    ])
      await assert.rejects(
        runtime.$queryRawUnsafe(query),
        /permission denied|must be owner|42501/i,
        query,
      );
    checks.push(
      "12 negative SQL operations denied: no identity credentials/session insertion or deletion, tenant/customer writes, Chat mutation, history rewrite, outbox deletion, commercial access or DDL/role administration",
    );
    process.stdout.write(
      JSON.stringify({
        result: "TICKETS_DURABLE_EVENTS_CONTINUITY_PASSED",
        checks,
        guardMatrix,
        limitation:
          "Tickets APIs compiled with restricted SQL role; Chat continuity harness uses actual source controllers/services/worker and synthetic development provider with disposable admin credential; no live WhatsApp certification, no SQL row isolation or activation",
      }) + "\n",
    );
  } finally {
    for (const socket of sockets) socket.disconnect();
    for (const worker of children) {
      if (worker.connected) worker.send("close");
    }
    for (const worker of children) {
      if (worker.exitCode === null)
        await Promise.race([
          once(worker, "exit"),
          new Promise<void>((resolve) => {
            const timer = setTimeout(() => {
              worker.kill("SIGKILL");
              resolve();
            }, 5000);
            timer.unref();
          }),
        ]);
    }
    if (timeoutTriggerInstalled)
      await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "${timeoutTrigger}" ON ticket_history`);
    await db.$executeRawUnsafe(`DROP FUNCTION IF EXISTS "${timeoutTrigger}"()`);
    if (triggerInstalled)
      await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "${trigger}" ON "ticket_history"`);
    await db.$executeRawUnsafe(`DROP FUNCTION IF EXISTS "${trigger}"()`);
    if (redis) await redis.quit();
    await runtime?.$disconnect();
    if (profileRole) {
      await db.$executeRawUnsafe(`DROP OWNED BY "${profileRole}"`);
      await db.$executeRawUnsafe(`DROP ROLE "${profileRole}"`);
    }
    await db.$disconnect();
  }
}
void (process.argv.includes("--child") ? child() : main()).catch((error) => {
  process.stderr.write(String(error.stack ?? error) + "\n");
  process.exitCode = 1;
});
