import "reflect-metadata";
import { processingProofDatabase } from "./processing-proof-profile";
import assert from "node:assert/strict";
import { fork, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { randomUUID, generateKeyPairSync, randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createServer } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import { JwtService } from "@nestjs/jwt";
import { Queue } from "bullmq";
import { PrismaClient } from "../src/generated/prisma";
import { seedTenantRoles } from "../src/platform/tenant-role-seed";
import { ControlEntitlementsService } from "../src/control/control-entitlements.service";
import { CONTROL_FEATURE_KEYS, CONTROL_LIMIT_KEYS } from "../src/control/control-policy";
import { ConfigService } from "@nestjs/config";
import { Module } from "@nestjs/common";
import { DirectoryRemoteBridge } from "../src/directory/directory-remote-bridge";
import { TicketEventOutbox } from "../src/tickets/ticket-event.outbox";
import type { InboundMessageEvent } from "../src/messaging/messaging.contracts";
import type { MessagingInboundService as InboundService } from "../src/messaging/messaging-inbound.service";
import type { RealtimeServerEvent } from "../src/realtime/realtime-events";
type ProofPublication = {
  kind: "proof-publish";
  id: string;
  target: { tenantId: string };
  event: RealtimeServerEvent;
  data: unknown;
};
const load = createRequire(__filename);
const services: Record<string, string> = {
  chat: "ChatApiModule",
  campaigns: "CampaignsApiModule",
  "evolution-ingress": "EvolutionIngressModule",
  realtime: "RealtimeTransportModule",
  "realtime-processor": "RealtimeProcessorModule",
  "chat-outbound": "ChatOutboundModule",
  "chat-maintenance": "ChatMaintenanceModule",
  "campaigns-processor": "CampaignsProcessorModule",
};
function guard() {
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/trixus_test_architecture");
}
async function child() {
  guard();
  assert.equal(process.env.JWT_SECRET, undefined);
  assert.equal(process.env.TRIXUS_JWT_PRIVATE_KEY, undefined);
  const name = process.argv[process.argv.indexOf("--service") + 1];
  assert.ok(services[name]);
  const folder = resolve(__dirname, "../dist-services", name);
  const { startServiceApplication } = load(
    resolve(folder, "service-composition/http-application.js"),
  );
  const domain = load(resolve(folder, `service-composition/${name}.module.js`));
  let proofComposition = domain[services[name]];
  if (name === "realtime-processor") {
    // Synthetic admission only inside this already guarded disposable proof; not a lease test.
    @Module({ imports: [domain.RealtimeProcessorModule.register(() => true)] })
    class ProofRealtimeProcessorModule {}
    proofComposition = ProofRealtimeProcessorModule;
  } else if (name === "chat-maintenance") {
    // Synthetic admission only inside this already guarded disposable proof; not a lease test.
    @Module({ imports: [domain.ChatMaintenanceModule.register(() => true)] })
    class ProofChatMaintenanceModule {}
    proofComposition = ProofChatMaintenanceModule;
  } else if (name === "chat-outbound") {
    // Synthetic local gate only after disposable guards; never a database lease proof.
    const { OwnershipAdmission } = load(resolve(folder, "processing/ownership-admission.js"));
    const proofAdmission = new OwnershipAdmission(() => 0, 30000, 6000);
    assert.equal(proofAdmission.confirm(proofAdmission.beginAcquisition()), true);
    @Module({ imports: [domain.ChatOutboundModule.register(proofAdmission)] })
    class ProofChatOutboundModule {}
    proofComposition = ProofChatOutboundModule;
  } else if (name === "campaigns-processor") {
    // Synthetic local gate only after disposable guards; never a database lease proof.
    const { OwnershipAdmission } = load(resolve(folder, "processing/ownership-admission.js"));
    const proofAdmission = new OwnershipAdmission(() => 0, 30000, 6000);
    assert.equal(proofAdmission.confirm(proofAdmission.beginAcquisition()), true);
    @Module({ imports: [domain.CampaignsProcessorModule.register(proofAdmission)] })
    class ProofCampaignsProcessorModule {}
    proofComposition = ProofCampaignsProcessorModule;
  }
  const app = await startServiceApplication(proofComposition, 0, "verifier", {
    bodyLimit: "100mb",
    urlencoded: true,
  });
  // Test-only fault injection around real compiled persistence, never a production switch.
  if (name === "evolution-ingress") {
    const { MessagingInboundService } = load(
      resolve(folder, "messaging/messaging-inbound.service.js"),
    );
    const inbound = app.get(MessagingInboundService),
      originalInbound = inbound.process.bind(inbound);
    const faults = new Set<string>();
    inbound.process = async (
      event: InboundMessageEvent,
      options?: Parameters<InboundService["process"]>[1],
    ) => {
      const result = await originalInbound(event, options);
      if (
        event.externalMessageId?.startsWith("ACKFAULT-") &&
        !faults.has(event.externalMessageId)
      ) {
        faults.add(event.externalMessageId);
        throw Error("Injected failure after Message commit, before webhook ACK");
      }
      return result;
    };
    const { PrismaService } = load(resolve(folder, "prisma/prisma.service.js"));
    const prisma = app.get(PrismaService),
      originalUpsert = prisma.outboxEvent.upsert.bind(prisma.outboxEvent);
    prisma.outboxEvent.upsert = async (
      args: Parameters<PrismaClient["outboxEvent"]["upsert"]>[0],
    ) => {
      const id = (args.create?.payload as { event?: { providerMessageId?: string } } | null)?.event
        ?.providerMessageId;
      if (id?.startsWith("STATUSFAULT-") && !faults.has(id)) {
        faults.add(id);
        throw Error("Injected retained-status storage failure before persistence");
      }
      return originalUpsert(args);
    };
  }
  process.send?.({ url: await app.getUrl() });
  process.on("message", async (message: unknown) => {
    if (message === "close") void app.close().then(() => process.disconnect());
    if (
      name === "realtime" &&
      message &&
      typeof message === "object" &&
      "kind" in message &&
      message.kind === "proof-publish"
    ) {
      const proof = message as ProofPublication;
      const { RealtimeService } = load(resolve(folder, "realtime/realtime.service.js"));
      await app.get(RealtimeService).publishAwaitable(proof.target, proof.event, proof.data, {
        eventId: proof.id,
        occurredAt: new Date(),
      });
      process.send?.({ published: proof.id });
    }
  });
}
async function main() {
  guard();
  const db = new PrismaClient(),
    children: ChildProcess[] = [],
    sockets: Array<{ disconnect(): void }> = [];
  const suffix = randomUUID(),
    checks: string[] = [];
  let loadReport: unknown = null;
  const providerMessages: Array<{ id: string; text: string }> = [];
  const historyPages: number[] = [];
  const providerMediaPayloads: string[] = [];
  const historyInstance = "history-" + suffix;
  const historyRecord = (index: number) => ({
    key: {
      id: "HISTORY-" + suffix + "-" + index,
      remoteJid: "5511988887777@s.whatsapp.net",
      fromMe: false,
    },
    message: { conversation: "History fixture " + index },
    messageTimestamp: Math.floor(Date.now() / 1000),
    pushName: "Synthetic history",
  });
  const fake = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk.toString();
    res.setHeader("content-type", "application/json");
    if (req.url?.includes("/chat/findChats/" + historyInstance)) {
      res.end(JSON.stringify([{ remoteJid: "5511988887777@s.whatsapp.net" }]));
      return;
    }
    if (req.url?.includes("/chat/findMessages/" + historyInstance)) {
      const body = JSON.parse(raw);
      historyPages.push(body.page);
      res.end(
        JSON.stringify(
          body.page === 1
            ? Array.from({ length: 100 }, (_, i) => historyRecord(i))
            : [historyRecord(99), historyRecord(100)],
        ),
      );
      return;
    }
    if (req.url?.includes("/message/sendMedia/")) {
      providerMediaPayloads.push(raw);
      res.end(
        JSON.stringify({
          key: {
            id: "synthetic-media-" + randomUUID(),
            remoteJid: "5511988887777@s.whatsapp.net",
            fromMe: true,
          },
          messageTimestamp: Math.floor(Date.now() / 1000),
        }),
      );
      return;
    }
    if (req.url?.includes("/group/create/")) {
      res.end(JSON.stringify({ id: "120363000" + suffix.replace(/[^0-9]/g, "") + "@g.us" }));
      return;
    }
    if (req.url?.includes("/message/sendText/")) {
      const body = JSON.parse(raw) as { number: string; text: string };
      const id = "synthetic-provider-" + randomUUID();
      providerMessages.push({ id, text: body.text });
      if (body.text.includes("AMBIGUOUS-S7")) {
        res.destroy();
        return;
      }
      res.end(
        JSON.stringify({
          key: { id, remoteJid: body.number + "@s.whatsapp.net", fromMe: true },
          message: { conversation: body.text },
          messageTimestamp: Math.floor(Date.now() / 1000),
        }),
      );
      return;
    }
    res.end(JSON.stringify({ profilePictureUrl: null, contacts: [], groups: [] }));
  });
  try {
    const [marker] = await db.$queryRaw<
      Array<{ database: string; marker: string }>
    >`SELECT current_database() AS database,current_setting('trixus.architecture_disposable',true) AS marker`;
    assert.equal(marker.database, "trixus_test_architecture");
    assert.equal(marker.marker, process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN);
    await new Promise<void>((r) => fake.listen(0, "127.0.0.1", r));
    const address = fake.address();
    assert.ok(address && typeof address !== "string");
    const keys = generateKeyPairSync("rsa", { modulusLength: 2048 }),
      privateKey = keys.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
      publicKey = keys.publicKey.export({ type: "spki", format: "pem" }).toString(),
      bridgeSecret = randomBytes(32).toString("hex");
    const actor = await db.user.create({
      data: {
        email: `chat-${suffix}@architecture.invalid`,
        name: "Synthetic Chat actor",
        passwordHash: "not-login",
        platformRole: "ADMIN",
      },
    });
    async function fixture(tag: string, chat = true) {
      const tenant = await db.tenant.create({
        data: { name: "Synthetic " + tag, slug: "chat-" + tag + "-" + suffix },
      });
      const roles = await seedTenantRoles(db as never, tenant.id);
      await new ControlEntitlementsService(db as never).save(
        tenant.id,
        {
          expectedRevision: 0,
          mode: "legacy",
          reason: "Disposable Chat proof",
          features: Object.fromEntries(
            CONTROL_FEATURE_KEYS.map((key) => [key, key !== "chat" || chat]),
          ),
          limits: Object.fromEntries(CONTROL_LIMIT_KEYS.map((key) => [key, 100000000])),
        },
        { userId: actor.id, platformRole: "ADMIN" } as never,
      );
      await db.tenantOnboarding.create({
        data: {
          tenantId: tenant.id,
          status: chat ? "COMPLETED" : "PENDING",
          ...(chat ? { completedAt: new Date() } : {}),
        },
      });
      const membership = await db.tenantMembership.create({
        data: { tenantId: tenant.id, userId: actor.id, roleId: roles.tenant_admin.id },
      });
      const department = await db.department.findFirstOrThrow({ where: { tenantId: tenant.id } });
      await db.departmentMembership.create({
        data: { tenantId: tenant.id, membershipId: membership.id, departmentId: department.id },
      });
      const contact = await db.contact.create({
        data: {
          tenantId: tenant.id,
          name: "Synthetic contact",
          phone: "11988887777",
          normalizedPhone: "5511988887777",
        },
      });
      const connection = await db.messagingConnection.create({
        data: {
          tenantId: tenant.id,
          name: "Development proof",
          providerType: "DEVELOPMENT",
          status: "CONNECTED",
        },
      });
      const conversation = await db.conversation.create({
        data: {
          tenantId: tenant.id,
          contactId: contact.id,
          connectionId: connection.id,
          protocol: "CHAT-PROOF-" + tag,
          status: "EM_ANDAMENTO",
          assignedMembershipId: membership.id,
          departmentId: department.id,
        },
      });
      return { tenant, membership, department, contact, connection, conversation };
    }
    const a = await fixture("a"),
      b = await fixture("b"),
      noChat = await fixture("without-chat", false);
    async function session(f: typeof a, seconds = 900) {
      const row = await db.authSession.create({
        data: {
          tenantId: f.tenant.id,
          membershipId: f.membership.id,
          userId: actor.id,
          expiresAt: new Date(Date.now() + 900000),
        },
      });
      const token = await new JwtService().signAsync(
        {
          sub: actor.id,
          tenantId: f.tenant.id,
          membershipId: f.membership.id,
          roleId: f.membership.roleId,
          roleKey: "tenant_admin",
          platformRole: "ADMIN",
          typ: "access",
          surface: "tenant",
          aud: "trixus-tenant",
          sid: row.id,
          iatMs: Date.now(),
        },
        { privateKey, algorithm: "RS256", issuer: "trixus-identity", expiresIn: seconds },
      );
      return { row, token };
    }
    const active = await session(a),
      revoked = await session(a),
      foreign = await session(b),
      noChatSession = await session(noChat);
    let transportUrl = "";
    async function launch(name: string) {
      const businessUrl = new URL(
        process.env.TRIXUS_PROCESSING_SQL_PROOF === "true"
          ? await processingProofDatabase(db, name)
          : process.env.DATABASE_URL!,
      );
      businessUrl.searchParams.set("connection_limit", "2");
      const env: NodeJS.ProcessEnv = {
        ...process.env,
        DATABASE_URL: businessUrl.toString(),
        TRIXUS_DATABASE_POOL_MAX: "2",
        TRIXUS_SERVICE_NAME: name,
        TRIXUS_TECHNICAL_METRICS_ENABLED: "true",
        TRIXUS_METRICS_TOKEN: "b".repeat(64),
        REDIS_URL: "redis://127.0.0.1:6379/0",
        TRIXUS_JWT_ASYMMETRIC_ENABLED: "true",
        TRIXUS_AUTH_TOKEN_ROLE: "verifier",
        TRIXUS_JWT_PUBLIC_KEY: publicKey,
        TRIXUS_QUEUE_ENABLED: "true",
        TRIXUS_REALTIME_ENABLED: "true",
        TRIXUS_REALTIME_REDIS_ADAPTER_ENABLED: "true",
        TRIXUS_REALTIME_BRIDGE_URL: transportUrl,
        TRIXUS_REALTIME_BRIDGE_SECRET: bridgeSecret,
        TRIXUS_TICKET_EVENT_BRIDGE_SECRET: bridgeSecret,
        TRIXUS_DIRECTORY_BRIDGE_SECRET: bridgeSecret,
        TRIXUS_CHAT_OUTBOUND_ENABLED: name === "chat-outbound" ? "true" : "false",
        TRIXUS_QUEUE_WORKER_ENABLED: name === "chat-outbound" ? "true" : "false",
        TRIXUS_OUTBOX_POLLER_ENABLED: name === "chat-outbound" ? "true" : "false",
        TRIXUS_CHAT_MAINTENANCE_ENABLED: name === "chat-maintenance" ? "true" : "false",
        TRIXUS_HISTORY_IMPORT_WORKER_ENABLED: name === "chat-maintenance" ? "true" : "false",
        TRIXUS_DEFERRED_REPLAY_WORKER_ENABLED: name === "chat-maintenance" ? "true" : "false",
        TRIXUS_PENDING_STATUS_WORKER_ENABLED: name === "chat-maintenance" ? "true" : "false",
        TRIXUS_REALTIME_INTENT_PROCESSOR_ENABLED: name === "realtime-processor" ? "true" : "false",
        TRIXUS_CAMPAIGNS_PROCESSOR_ENABLED: name === "campaigns-processor" ? "true" : "false",
        TRIXUS_CAMPAIGN_CONCURRENCY: "1",
        TRIXUS_CAMPAIGN_ATTACHMENTS_ENABLED: "true",
        TRIXUS_CAMPAIGN_MESSAGES_PER_MINUTE: "600",
        TRIXUS_CAMPAIGN_BATCH_SIZE: "5",
        EVOLUTION_BASE_URL: `http://127.0.0.1:${address.port}`,
        EVOLUTION_API_KEY: "synthetic-only",
        EVOLUTION_WEBHOOK_SECRET: "synthetic-webhook-" + suffix,
        TRIXUS_MESSAGE_STORAGE_LOCAL_PATH: "/tmp/trixus-chat-" + suffix,
      };
      delete env.JWT_SECRET;
      delete env.JWT_REFRESH_SECRET;
      delete env.TRIXUS_JWT_PRIVATE_KEY;
      const processChild = fork(__filename, ["--service", name], {
        env,
        stdio: ["ignore", "ignore", "inherit", "ipc"],
      });
      children.push(processChild);
      const url = await Promise.race([
        once(processChild, "message").then(([m]) => (m as { url: string }).url),
        once(processChild, "exit").then(() => {
          throw Error(name + " exited before readiness");
        }),
        delay(20000).then(() => {
          throw Error(name + " startup timeout");
        }),
      ]);
      assert.equal((await fetch(url + "/api/health/ready")).status, 200);
      return { url, process: processChild };
    }
    const transport = await launch("realtime");
    transportUrl = transport.url;
    const api = await launch("chat"),
      campaigns = await launch("campaigns"),
      ingress = await launch("evolution-ingress"),
      outbound = await launch("chat-outbound"),
      events = await launch("realtime-processor"),
      maintenance = await launch("chat-maintenance");
    async function request(
      base: string,
      token: string | null,
      method: string,
      path: string,
      body?: unknown,
    ) {
      return fetch(base + "/api" + path, {
        method,
        headers: {
          "x-request-id": "proof-" + randomUUID(),
          ...(token ? { Authorization: "Bearer " + token } : {}),
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    }
    const { io } = load("socket.io-client");
    async function connect(token: string) {
      const socket = io(transport.url + "/realtime", {
        auth: { accessToken: token },
        transports: ["websocket"],
        reconnection: false,
      });
      sockets.push(socket);
      await Promise.race([
        once(socket, "realtime.ready"),
        once(socket, "connect_error").then(([error]) => {
          throw error;
        }),
        delay(5000).then(() => {
          throw Error("Socket ready timeout");
        }),
      ]);
      return socket;
    }
    const allowed = await connect(active.token),
      old = await connect(revoked.token),
      denied = await connect(foreign.token);
    const received = once(allowed, "conversation.updated"),
      foreignEvents: unknown[] = [];
    denied.on("conversation.updated", (e: unknown) => foreignEvents.push(e));
    const sent = await request(
      api.url,
      active.token,
      "POST",
      `/conversations/${a.conversation.id}/messages`,
      { content: "Message from independent Chat API", clientMessageId: randomUUID() },
    );
    assert.equal(sent.status, 201, await sent.clone().text());
    const message = (await sent.json()) as { id: string };
    const traceId = sent.headers.get("x-request-id");
    assert.ok(traceId);
    const persistedRequest = await db.outboxEvent.findFirstOrThrow({
      where: {
        tenantId: a.tenant.id,
        aggregateId: message.id,
        type: "MESSAGING_OUTBOUND_REQUESTED",
      },
    });
    assert.equal((persistedRequest.payload as { correlationId?: string }).correlationId, traceId);
    for (let i = 0; i < 100; i++) {
      const row = await db.message.findUniqueOrThrow({ where: { id: message.id } });
      if (row.status === "SENT") break;
      await delay(50);
    }
    assert.equal(
      (await db.message.findUniqueOrThrow({ where: { id: message.id } })).status,
      "SENT",
    );
    const inspectionQueue = new Queue("messaging-outbound", {
      connection: { host: "127.0.0.1", port: 6379 },
    });
    try {
      const queued = await inspectionQueue.getJob("message-" + message.id);
      assert.equal(queued?.data.correlationId, traceId);
    } finally {
      await inspectionQueue.close();
    }
    const correlatedStatus = await db.outboxEvent.findFirstOrThrow({
      where: {
        tenantId: a.tenant.id,
        type: "realtime.publish.requested.v1",
        payload: { path: ["data", "messageId"], equals: message.id },
      },
      orderBy: { createdAt: "desc" },
    });
    assert.equal((correlatedStatus.payload as { correlationId?: string }).correlationId, traceId);
    checks.push(
      "HTTP correlation persisted in outbox, real BullMQ job and realtime intent after execution in another OS process",
    );
    if (process.env.TRIXUS_MODULAR_LOAD_PROOF === "true") {
      const snapshot = async () => {
        const [database] = await db.$queryRawUnsafe<Array<Record<string, string>>>(
          `SELECT xact_commit::text,xact_rollback::text,blks_read::text,blks_hit::text,deadlocks::text,pg_database_size(current_database())::text AS database_bytes,pg_current_wal_lsn()::text AS wal_lsn FROM pg_stat_database WHERE datname=current_database()`,
        );
        const response = await fetch(api.url + "/internal/metrics", {
          headers: { authorization: "Bearer " + "b".repeat(64) },
        });
        assert.equal(response.status, 200);
        const metrics = await response.text();
        const gauge = (name: string) => {
          const value = Number(new RegExp("^" + name + " ([0-9.e+\\-]+)$", "m").exec(metrics)?.[1]);
          assert.ok(Number.isFinite(value), `Required process metric missing: ${name}`);
          return value;
        };
        return {
          database,
          process: {
            rssBytes: gauge("trixus_process_rss_bytes"),
            cpuSeconds: gauge("trixus_process_cpu_seconds"),
            eventLoopP99MsSinceStart: gauge("trixus_event_loop_p99_ms"),
          },
        };
      };
      const before = await snapshot(),
        samples: Array<{ connections: number; active: number; waitingLocks: number }> = [],
        workloads = [];
      let sampling = true;
      const sampler = (async () => {
        while (sampling) {
          const [sample] = await db.$queryRawUnsafe<
            Array<{ connections: number; active: number; waitingLocks: number }>
          >(
            `SELECT count(*)::int AS connections,count(*) FILTER(WHERE state='active')::int AS active,(SELECT count(*)::int FROM pg_locks WHERE NOT granted) AS "waitingLocks" FROM pg_stat_activity WHERE datname=current_database()`,
          );
          samples.push(sample);
          await delay(25);
        }
      })();
      try {
        for (const [concurrency, count] of [
          [1, 32],
          [8, 128],
          [16, 256],
        ]) {
          const durations: number[] = [];
          let cursor = 0;
          const started = performance.now();
          await Promise.all(
            Array.from({ length: concurrency }, async () => {
              while (cursor++ < count) {
                const start = performance.now(),
                  result = await request(api.url, active.token, "GET", "/conversations");
                assert.equal(result.status, 200);
                await result.text();
                durations.push(performance.now() - start);
              }
            }),
          );
          const elapsedMs = performance.now() - started;
          durations.sort((a, b) => a - b);
          const percentile = (p: number) => durations[Math.ceil(p * durations.length) - 1];
          workloads.push({
            route: "GET /conversations",
            concurrency,
            requests: count,
            elapsedMs,
            requestsPerSecond: count / (elapsedMs / 1000),
            p50Ms: percentile(0.5),
            p95Ms: percentile(0.95),
            p99Ms: percentile(0.99),
          });
        }
      } finally {
        sampling = false;
        await sampler;
      }
      const after = await snapshot();
      const [wal] = await db.$queryRawUnsafe<Array<{ bytes: string }>>(
        "SELECT pg_wal_lsn_diff($1::pg_lsn,$2::pg_lsn)::text AS bytes",
        after.database.wal_lsn,
        before.database.wal_lsn,
      );
      const plan = await db.$queryRawUnsafe<Array<Record<string, unknown>>>(
        'EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) SELECT id FROM conversations WHERE "tenantId"=$1::text ORDER BY "createdAt" DESC LIMIT 25',
        a.tenant.id,
      );
      loadReport = {
        scope: "synthetic local baseline, not VPS capacity certification or throughput promise",
        workloads,
        before,
        after,
        walBytes: wal.bytes,
        sampledDatabaseConnectionsMax: Math.max(...samples.map((sample) => sample.connections)),
        sampledActiveConnectionsMax: Math.max(...samples.map((sample) => sample.active)),
        sampledWaitingLocksMax: Math.max(...samples.map((sample) => sample.waitingLocks)),
        samples: samples.length,
        representativeQueryPlan: plan[0]?.["QUERY PLAN"],
        sqlStatementCounter:
          "not instrumented; transaction counters and one actual query plan measured",
      };
      checks.push(
        "416 authenticated business reads across three concurrency levels, with real PostgreSQL, Redis, transport and process/pool/lock/WAL baseline",
      );
    }
    await Promise.race([
      received,
      delay(5000).then(() => {
        throw Error("Durable remote realtime timeout");
      }),
    ]);
    assert.equal(foreignEvents.length, 0);
    checks.push(
      "compiled Chat API, outbound owner, durable event dispatcher and pure realtime transport run in distinct OS processes; development provider sends message; foreign tenant receives no event",
    );
    assert.equal(
      (await request(api.url, foreign.token, "GET", `/conversations/${a.conversation.id}/messages`))
        .status,
      404,
    );
    assert.equal(
      (await request(api.url, noChatSession.token, "GET", "/conversations")).status,
      403,
    );
    assert.equal(
      (await request(api.url, noChatSession.token, "GET", "/messaging/connections")).status,
      200,
    );
    assert.equal(
      (await request(campaigns.url, noChatSession.token, "GET", "/campaigns")).status,
      200,
    );
    checks.push(
      "Chat disabled with unfinished Chat onboarding blocks Chat but preserves Campaigns and shared connection administration",
    );
    const instance = "stage7-" + suffix;
    const evo = await db.messagingConnection.create({
      data: {
        tenantId: a.tenant.id,
        name: instance,
        externalReference: instance,
        providerType: "EVOLUTION",
        status: "CONNECTED",
      },
    });
    const remoteId = "INBOUND-" + suffix;
    async function webhook(body: unknown, key = "synthetic-webhook-" + suffix) {
      return fetch(ingress.url + "/api/webhooks/evolution", {
        method: "POST",
        headers: { "content-type": "application/json", jwt_key: key },
        body: JSON.stringify(body),
      });
    }
    const early = {
      event: "messages.update",
      instance,
      data: {
        key: { id: remoteId, remoteJid: "5511988887777@s.whatsapp.net", fromMe: false },
        status: "read",
      },
    };
    assert.equal((await webhook(early, "wrong")).status, 401);
    const status = await webhook(early);
    assert.equal(status.status, 200, await status.clone().text());
    assert.equal(
      await db.outboxEvent.count({
        where: { tenantId: a.tenant.id, type: "messaging.status.pending.v1" },
      }),
      1,
    );
    const inbound = {
      event: "messages.upsert",
      instance,
      data: {
        key: { id: remoteId, remoteJid: "5511988887777@s.whatsapp.net", fromMe: false },
        message: { conversation: "Actual webhook inbound" },
        messageTimestamp: Math.floor(Date.now() / 1000),
        pushName: "Synthetic sender",
      },
    };
    assert.equal((await webhook(inbound)).status, 200);
    assert.equal((await webhook(inbound)).status, 200);
    assert.equal(
      await db.message.count({
        where: { tenantId: a.tenant.id, connectionId: evo.id, providerMessageId: remoteId },
      }),
      1,
    );
    for (let i = 0; i < 100; i++) {
      const row = await db.message.findFirst({
        where: { tenantId: a.tenant.id, connectionId: evo.id, providerMessageId: remoteId },
      });
      if (row?.status === "READ") break;
      await delay(50);
    }
    const inboundMessage = await db.message.findFirstOrThrow({
      where: { tenantId: a.tenant.id, connectionId: evo.id, providerMessageId: remoteId },
    });
    assert.equal(inboundMessage.status, "READ");
    checks.push(
      "real Evolution ingress rejects invalid secret; status before Message is persisted before ACK and replayed by separate maintenance process; duplicate inbound creates one Message",
    );
    const statusFaultId = "STATUSFAULT-" + suffix;
    const failedEarly = {
      ...early,
      data: { ...early.data, key: { ...early.data.key, id: statusFaultId } },
    };
    assert.equal((await webhook(failedEarly)).status, 500);
    assert.equal(
      await db.outboxEvent.count({
        where: {
          tenantId: a.tenant.id,
          type: "messaging.status.pending.v1",
          payload: { path: ["event", "providerMessageId"], equals: statusFaultId },
        },
      }),
      0,
    );
    assert.equal((await webhook(failedEarly)).status, 200);
    assert.equal(
      await db.outboxEvent.count({
        where: {
          tenantId: a.tenant.id,
          type: "messaging.status.pending.v1",
          payload: { path: ["event", "providerMessageId"], equals: statusFaultId },
        },
      }),
      1,
    );
    const ackFaultId = "ACKFAULT-" + suffix;
    const ackFault = {
      ...inbound,
      data: { ...inbound.data, key: { ...inbound.data.key, id: ackFaultId } },
    };
    assert.equal((await webhook(ackFault)).status, 500);
    assert.equal(
      await db.message.count({ where: { tenantId: a.tenant.id, providerMessageId: ackFaultId } }),
      1,
    );
    assert.equal((await webhook(ackFault)).status, 200);
    assert.equal(
      await db.message.count({ where: { tenantId: a.tenant.id, providerMessageId: ackFaultId } }),
      1,
    );
    checks.push(
      "test-injected retained-status storage failure returns HTTP500 before ACK with no record; retry stores one; injected post-Message-commit pre-ACK failure returns HTTP500 and retry deduplicates the committed Message",
    );
    const pausedId = "PAUSED-" + suffix;
    await db.messagingConnection.update({ where: { id: evo.id }, data: { serviceEnabled: false } });
    const pausedInbound = {
      ...inbound,
      data: { ...inbound.data, key: { ...inbound.data.key, id: pausedId } },
    };
    assert.equal((await webhook(pausedInbound)).status, 200);
    assert.equal(
      await db.message.count({ where: { tenantId: a.tenant.id, providerMessageId: pausedId } }),
      0,
    );
    assert.equal(
      await db.outboxEvent.count({
        where: { tenantId: a.tenant.id, type: "messaging.service.deferred", status: "PENDING" },
      }),
      1,
    );
    const maintenanceExit = once(maintenance.process, "exit");
    maintenance.process.send("close");
    await maintenanceExit;
    await db.messagingConnection.update({ where: { id: evo.id }, data: { serviceEnabled: true } });
    const historyStart = new Date(Date.now() - 86400000);
    const historyConnection = await db.messagingConnection.create({
      data: {
        tenantId: a.tenant.id,
        name: historyInstance,
        externalReference: historyInstance,
        providerType: "EVOLUTION",
        status: "CONNECTED",
        importHistoryEnabled: true,
        importHistoryStartDate: historyStart,
      },
    });
    const firstHistory = {
      event: "messages.upsert",
      instance: historyInstance,
      data: historyRecord(0),
    };
    assert.equal((await webhook(firstHistory)).status, 200);
    const historyJob = await db.messagingHistoryImport.create({
      data: {
        tenantId: a.tenant.id,
        connectionId: historyConnection.id,
        kind: "DIRECT",
        status: "RUNNING",
        startDate: historyStart,
        startedAt: new Date(),
      },
    });
    await launch("chat-maintenance");
    for (let i = 0; i < 400; i++) {
      if (
        (await db.messagingHistoryImport.findUniqueOrThrow({ where: { id: historyJob.id } }))
          .status === "COMPLETED"
      )
        break;
      await delay(50);
    }
    const finishedHistory = await db.messagingHistoryImport.findUniqueOrThrow({
      where: { id: historyJob.id },
    });
    assert.equal(
      finishedHistory.status,
      "COMPLETED",
      finishedHistory.error ?? "history incomplete",
    );
    assert.equal(
      await db.message.count({
        where: { tenantId: a.tenant.id, connectionId: historyConnection.id },
      }),
      101,
    );
    assert.equal(finishedHistory.messagesImported, 100);
    assert.equal(finishedHistory.messagesSkipped, 1);
    assert.deepEqual(historyPages, [1, 2]);
    checks.push(
      "interrupted RUNNING history job resumes in restarted maintenance process; real HTTP provider pages 1/2 return 102 records with overlap; 101 unique Messages persist and the preexisting Message is skipped; recovery uses full scan/deduplication, not durable provider-page cursor",
    );
    for (let i = 0; i < 100; i++) {
      if (await db.message.count({ where: { tenantId: a.tenant.id, providerMessageId: pausedId } }))
        break;
      await delay(50);
    }
    assert.equal(
      await db.message.count({ where: { tenantId: a.tenant.id, providerMessageId: pausedId } }),
      1,
    );
    assert.equal((await webhook(pausedInbound)).status, 200);
    assert.equal(
      await db.message.count({ where: { tenantId: a.tenant.id, providerMessageId: pausedId } }),
      1,
    );
    checks.push(
      "paused ingress ACK retains a durable event without creating Message; maintenance restart and resume replay it once, and a duplicate webhook remains deduplicated",
    );
    await db.authSession.update({ where: { id: revoked.row.id }, data: { revokedAt: new Date() } });
    const oldEvents: unknown[] = [];
    old.on("authorization.updated", (e: unknown) => oldEvents.push(e));
    const { RealtimeIntentProducer } = load(
      resolve(__dirname, "../dist-services/chat/realtime/realtime-intent.producer.js"),
    );
    const producer = new RealtimeIntentProducer(
      db,
      new ConfigService({ TRIXUS_REALTIME_ENABLED: "true" }),
    );
    const authorized = once(allowed, "authorization.updated");
    await producer.record({ tenantId: a.tenant.id }, "authorization.updated", {
      tenantId: a.tenant.id,
      reason: "silent-socket-revocation-proof",
    });
    await Promise.race([
      authorized,
      delay(5000).then(() => {
        throw Error("Authorization event timeout");
      }),
    ]);
    await delay(100);
    assert.equal(oldEvents.length, 0);
    checks.push(
      "revoked ordinary silent socket receives no authorization notification while live session remains served",
    );
    const persistedExpiry = await session(a),
      jwtExpiry = await session(a, 3);
    const expiredStoredSocket = await connect(persistedExpiry.token),
      expiredJwtSocket = await connect(jwtExpiry.token);
    await db.authSession.update({
      where: { id: persistedExpiry.row.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await delay(3100);
    for (const event of [
      "message.created",
      "presence.updated",
      "notification.created",
      "authorization.updated",
    ]) {
      const rejected: unknown[] = [];
      const collect = (value: unknown) => rejected.push(value);
      for (const socket of [old, expiredStoredSocket, expiredJwtSocket]) socket.on(event, collect);
      const delivery = once(allowed, event);
      const id = randomUUID();
      const published = new Promise<void>((resolve) => {
        const listener = (message: unknown) => {
          if (
            message &&
            typeof message === "object" &&
            "published" in message &&
            message.published === id
          ) {
            transport.process.off("message", listener);
            resolve();
          }
        };
        transport.process.on("message", listener);
      });
      transport.process.send({
        kind: "proof-publish",
        id,
        target: { tenantId: a.tenant.id },
        event,
        data: { tenantId: a.tenant.id, conversationId: a.conversation.id, proof: suffix },
      });
      await Promise.race([
        Promise.all([published, delivery]),
        delay(5000).then(() => {
          throw Error("Session event proof timeout: " + event);
        }),
      ]);
      await delay(50);
      assert.equal(rejected.length, 0, event + " must not reach revoked/expired silent sessions");
      for (const socket of [old, expiredStoredSocket, expiredJwtSocket]) socket.off(event, collect);
    }
    checks.push(
      "silent ordinary revoked, persisted-expired and JWT-expired sockets receive no message, presence, notification or authorization events; live socket receives all four",
    );
    const { MessagingStatusService } = load(
      resolve(__dirname, "../dist-services/chat/messaging/messaging-status.service.js"),
    );
    const statusService = new MessagingStatusService(db);
    for (let i = 0; i < 5; i++) {
      await db.message.update({ where: { id: inboundMessage.id }, data: { status: "SENT" } });
      await Promise.all(
        ["READ", "DELIVERED"].map((status) =>
          statusService.process({
            tenantId: a.tenant.id,
            connectionId: evo.id,
            providerMessageId: remoteId,
            status,
            occurredAt: new Date(),
          }),
        ),
      );
      assert.equal(
        (await db.message.findUniqueOrThrow({ where: { id: inboundMessage.id } })).status,
        "READ",
      );
    }
    checks.push(
      "real PostgreSQL concurrent READ/DELIVERED updates finish READ in five races with compare-and-swap, without status regression",
    );
    const campaignWorker = await launch("campaigns-processor");
    async function campaign(
      label: string,
      contactIds = [a.contact.id],
      extra: Record<string, unknown> = {},
    ) {
      const response = await request(campaigns.url, active.token, "POST", "/campaigns", {
        name: label + " " + suffix,
        messageText: label + " " + suffix + " {{contact.name}}",
        connectionId: evo.id,
        audience: { type: "CONTACTS", contactIds },
        ...extra,
      });
      assert.equal(response.status, 201, await response.clone().text());
      const created = (await response.json()) as { id: string };
      const started = await request(
        campaigns.url,
        active.token,
        "POST",
        `/campaigns/${created.id}/start`,
        { confirm: true, expectedEligibleCount: contactIds.length },
      );
      assert.equal(started.status, 201, await started.clone().text());
      return created;
    }
    const normal = await campaign("NORMAL-S7");
    for (let i = 0; i < 100; i++) {
      const row = await db.message.findFirst({ where: { campaignId: normal.id } });
      if (row?.status === "SENT") break;
      await delay(50);
    }
    const normalMessage = await db.message.findFirstOrThrow({ where: { campaignId: normal.id } });
    assert.equal(normalMessage.status, "SENT");
    assert.match(normalMessage.providerMessageId ?? "", /^synthetic-provider-/);
    assert.equal(await db.message.count({ where: { campaignId: normal.id } }), 1);
    assert.equal(providerMessages.filter((m) => m.text.includes("NORMAL-S7 " + suffix)).length, 1);
    const edited = await request(
      api.url,
      active.token,
      "PATCH",
      `/conversations/${normalMessage.conversationId}/messages/${normalMessage.id}`,
      { content: "Edited through separate Chat API" },
    );
    assert.equal(edited.status, 200, await edited.clone().text());
    assert.equal(
      (await db.message.findUniqueOrThrow({ where: { id: normalMessage.id } })).content,
      "Edited through separate Chat API",
    );
    const reacted = await request(
      api.url,
      active.token,
      "POST",
      `/conversations/${normalMessage.conversationId}/messages/${normalMessage.id}/reactions`,
      { emoji: "👍" },
    );
    assert.equal(reacted.status, 201, await reacted.clone().text());
    assert.equal(
      await db.messageReaction.count({
        where: { tenantId: a.tenant.id, messageId: normalMessage.id, emoji: "👍" },
      }),
      1,
    );
    assert.equal(
      (
        await webhook({
          ...early,
          data: {
            ...early.data,
            key: { ...early.data.key, id: normalMessage.providerMessageId, fromMe: true },
          },
        })
      ).status,
      200,
    );
    assert.equal(
      (await db.message.findUniqueOrThrow({ where: { id: normalMessage.id } })).status,
      "READ",
    );
    const quick = await request(api.url, active.token, "POST", "/quick-replies", {
      title: "Synthetic quick reply",
      shortcut: "hello",
      content: "Hello from the catalog",
    });
    assert.equal(quick.status, 201, await quick.clone().text());
    const quickBody = await quick.json();
    assert.ok(
      (await (await request(api.url, active.token, "GET", "/quick-replies")).json()).some(
        (item: { id: string }) => item.id === quickBody.id,
      ),
    );
    assert.ok(
      !(await (await request(api.url, foreign.token, "GET", "/quick-replies")).json()).some(
        (item: { id: string }) => item.id === quickBody.id,
      ),
    );
    await db.departmentConnection.create({
      data: { tenantId: a.tenant.id, departmentId: a.department.id, connectionId: evo.id },
    });
    const group = await request(api.url, active.token, "POST", "/groups", {
      name: "Synthetic group",
      connectionId: evo.id,
      participantContactIds: [a.contact.id],
    });
    assert.equal(group.status, 201, await group.clone().text());
    const groupBody = await group.json();
    assert.equal(
      (await request(api.url, active.token, "GET", `/groups/${groupBody.id}`)).status,
      200,
    );
    assert.equal(
      (await request(api.url, foreign.token, "GET", `/groups/${groupBody.id}`)).status,
      404,
    );
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jL4sAAAAASUVORK5CYII=",
      "base64",
    );
    const media = await fetch(api.url + `/api/conversations/${a.conversation.id}/messages/media`, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + active.token,
        "Content-Type": "image/png",
        "x-file-name": "synthetic.png",
        "x-client-message-id": randomUUID(),
      },
      body: png,
    });
    assert.equal(media.status, 201, await media.clone().text());
    const mediaBody = await media.json();
    const download = await request(
      api.url,
      active.token,
      "GET",
      `/conversations/${a.conversation.id}/messages/${mediaBody.id}/media/download`,
    );
    assert.equal(download.status, 200);
    assert.deepEqual(Buffer.from(await download.arrayBuffer()), png);
    assert.equal(
      (
        await request(
          api.url,
          foreign.token,
          "GET",
          `/conversations/${a.conversation.id}/messages/${mediaBody.id}/media/download`,
        )
      ).status,
      404,
    );
    const oversize = await fetch(
      api.url + `/api/conversations/${a.conversation.id}/messages/media`,
      {
        method: "POST",
        headers: {
          Authorization: "Bearer " + active.token,
          "Content-Type": "image/png",
          "x-file-name": "oversize.png",
          "x-file-size": String(8 * 1024 * 1024 + 1),
        },
        body: png,
      },
    );
    assert.equal(oversize.status, 413, await oversize.clone().text());
    checks.push(
      "real Chat HTTP persists edit/reaction and Campaign message READ receipt; quick-reply catalog stays tenant-scoped; synthetic Evolution group creation/read denies foreign tenant; raw PNG upload/download preserves bytes, foreign media is denied and IMAGE declared size over 8MiB is rejected",
    );
    const directoryBridge = new DirectoryRemoteBridge(
      new ConfigService({
        TRIXUS_DIRECTORY_BRIDGE_URL: api.url,
        TRIXUS_DIRECTORY_BRIDGE_SECRET: bridgeSecret,
      }),
      db as never,
    );
    assert.equal(
      (await directoryBridge.syncMissing({ tenantId: a.tenant.id, contacts: [a.contact as never] }))
        .size,
      0,
    );
    assert.deepEqual(
      await directoryBridge.findContacts({ tenantId: a.tenant.id, instanceName: instance }),
      [],
    );
    const directoryEvent = once(allowed, "contact.updated");
    await directoryBridge.deliverEvent("event.contact", {
      tenantId: a.tenant.id,
      contactId: a.contact.id,
    });
    await Promise.race([
      directoryEvent,
      delay(5000).then(() => {
        throw Error("Directory bridge event timeout");
      }),
    ]);
    checks.push(
      "Directory L04 remote adapter reaches compiled Chat bridge for synchronous photo enrichment, agenda read and remote contact event without importing Directory/AppModule into Chat",
    );
    await db.messagingConnection.update({
      where: { id: noChat.connection.id },
      data: { providerType: "EVOLUTION", externalReference: "quota-" + suffix },
    });
    const quotaDraft = await request(campaigns.url, noChatSession.token, "POST", "/campaigns", {
      name: "Quota proof",
      messageText: "Quota proof",
      connectionId: noChat.connection.id,
      audience: { type: "CONTACTS", contactIds: [noChat.contact.id] },
    });
    assert.equal(quotaDraft.status, 201, await quotaDraft.clone().text());
    const quotaId = (await quotaDraft.json()).id;
    await new ControlEntitlementsService(db as never).save(
      noChat.tenant.id,
      {
        expectedRevision: 1,
        mode: "legacy",
        reason: "Synthetic quota proof",
        features: Object.fromEntries(CONTROL_FEATURE_KEYS.map((key) => [key, key !== "chat"])),
        limits: Object.fromEntries(
          CONTROL_LIMIT_KEYS.map((key) => [
            key,
            ["maxCampaigns", "maxCampaignRecipients"].includes(key) ? 0 : 100000000,
          ]),
        ),
      },
      { userId: actor.id, platformRole: "ADMIN" } as never,
    );
    assert.equal(
      (
        await request(campaigns.url, noChatSession.token, "POST", `/campaigns/${quotaId}/start`, {
          confirm: true,
          expectedEligibleCount: 1,
        })
      ).status,
      409,
    );
    assert.equal(await db.campaignRecipient.count({ where: { campaignId: quotaId } }), 0);
    assert.equal(await db.message.count({ where: { campaignId: quotaId } }), 0);
    assert.equal(
      (
        await request(campaigns.url, noChatSession.token, "POST", "/campaigns", {
          name: "Quota rejected",
          messageText: "Quota rejected",
          connectionId: noChat.connection.id,
          audience: { type: "CONTACTS", contactIds: [noChat.contact.id] },
        })
      ).status,
      409,
    );
    checks.push(
      "real Campaign API denies maxCampaignRecipients and maxCampaigns quotas before recipients, Message or external delivery are created",
    );
    const pdf = Buffer.from("%PDF-test");
    const attached = await campaign("ATTACH-S7", [a.contact.id], {
      attachment: {
        fileName: "synthetic.pdf",
        mimeType: "application/pdf",
        size: pdf.length,
        dataUrl: "data:application/pdf;base64," + pdf.toString("base64"),
      },
    });
    for (let i = 0; i < 100; i++) {
      if ((await db.message.findFirst({ where: { campaignId: attached.id } }))?.status === "SENT")
        break;
      await delay(50);
    }
    const attachedMessage = await db.message.findFirstOrThrow({
      where: { campaignId: attached.id },
    });
    assert.equal(attachedMessage.status, "SENT");
    assert.equal(attachedMessage.type, "DOCUMENT");
    assert.equal(providerMediaPayloads.length, 1);
    assert.ok(providerMediaPayloads[0].includes("%PDF-test"));
    assert.equal(
      (
        await request(
          api.url,
          active.token,
          "GET",
          `/conversations/${attachedMessage.conversationId}/messages/${attachedMessage.id}/media/download`,
        )
      ).status,
      403,
    );
    const startedAttachmentConversation = await request(
      api.url,
      active.token,
      "PATCH",
      `/conversations/${attachedMessage.conversationId}/assignee`,
      { self: true, departmentId: a.department.id },
    );
    assert.equal(
      startedAttachmentConversation.status,
      200,
      await startedAttachmentConversation.clone().text(),
    );
    const attachedDownload = await request(
      api.url,
      active.token,
      "GET",
      `/conversations/${attachedMessage.conversationId}/messages/${attachedMessage.id}/media/download`,
    );
    assert.equal(attachedDownload.status, 200);
    assert.deepEqual(Buffer.from(await attachedDownload.arrayBuffer()), pdf);
    checks.push(
      "compiled Campaign API freezes PDF attachment, separate worker creates DOCUMENT Message and stored download preserves its original bytes",
    );
    const sqlName = "architecture_l07_" + suffix.replaceAll("-", "");
    await db.$executeRawUnsafe(`CREATE SEQUENCE "${sqlName}_sequence"`);
    await db.$executeRawUnsafe(
      `CREATE FUNCTION "${sqlName}"() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$ BEGIN IF position('SAFE-S7 ${suffix}' in NEW.content)=1 AND nextval('"${sqlName}_sequence"')=1 THEN RAISE EXCEPTION 'Synthetic pre-Message serialization rollback' USING ERRCODE='40001'; END IF; IF position('CANCEL-S7 ${suffix}' in NEW.content)=1 THEN PERFORM pg_sleep(1); END IF; RETURN NEW; END $$`,
    );
    // Fixture-only fault injector owns its sequence; runtime roles receive no
    // sequence privilege or executable SECURITY DEFINER capability.
    await db.$executeRawUnsafe(`REVOKE ALL ON FUNCTION "${sqlName}"() FROM PUBLIC`);
    await db.$executeRawUnsafe(
      `CREATE TRIGGER "${sqlName}" BEFORE INSERT ON messages FOR EACH ROW EXECUTE FUNCTION "${sqlName}"()`,
    );
    try {
      const safe = await campaign("SAFE-S7");
      for (let i = 0; i < 100; i++) {
        if ((await db.message.findFirst({ where: { campaignId: safe.id } }))?.status === "SENT")
          break;
        await delay(50);
      }
      assert.equal(await db.message.count({ where: { campaignId: safe.id } }), 1);
      assert.equal(
        (await db.message.findFirstOrThrow({ where: { campaignId: safe.id } })).status,
        "SENT",
      );
      const safeRecipient = await db.campaignRecipient.findFirstOrThrow({
        where: { campaignId: safe.id },
      });
      assert.ok(safeRecipient.attempts >= 2, "rollback must be followed by a new claim");
      assert.equal(providerMessages.filter((m) => m.text.includes("SAFE-S7 " + suffix)).length, 1);
      const otherContact = await db.contact.create({
        data: {
          tenantId: a.tenant.id,
          name: "Second cancellation contact",
          phone: "11988887778",
          normalizedPhone: "5511988887778",
        },
      });
      const cancelled = await campaign("CANCEL-S7", [a.contact.id, otherContact.id]);
      for (let i = 0; i < 100; i++) {
        if (
          await db.campaignRecipient.count({
            where: { campaignId: cancelled.id, status: "PROCESSING" },
          })
        )
          break;
        await delay(10);
      }
      assert.equal(
        await db.campaignRecipient.count({
          where: { campaignId: cancelled.id, status: "PROCESSING" },
        }),
        1,
      );
      const cancellation = await request(
        campaigns.url,
        active.token,
        "POST",
        `/campaigns/${cancelled.id}/cancel`,
      );
      assert.equal(cancellation.status, 201, await cancellation.clone().text());
      const drainingCampaign = once(campaignWorker.process, "exit");
      campaignWorker.process.send("close");
      const [drainedCode] = await Promise.race([
        drainingCampaign,
        delay(5000).then(() => {
          throw Error("Active Campaign job did not drain in five seconds");
        }),
      ]);
      assert.equal(drainedCode, 0);
      await launch("campaigns-processor");

      for (let i = 0; i < 100; i++) {
        if (
          (await db.campaign.findUniqueOrThrow({ where: { id: cancelled.id } })).status ===
          "CANCELLED"
        )
          break;
        await delay(50);
      }
      assert.equal(
        (await db.campaign.findUniqueOrThrow({ where: { id: cancelled.id } })).status,
        "CANCELLED",
      );
      assert.equal(await db.message.count({ where: { campaignId: cancelled.id } }), 1);
      assert.equal(
        await db.campaignRecipient.count({
          where: { campaignId: cancelled.id, status: "CANCELLED" },
        }),
        1,
      );
      checks.push(
        "real PostgreSQL pre-Message serialization rollback is recovered by BullMQ with two claims but one Message/external send; concurrent cancel while one claim is in progress drains the active worker before exit, restarts processing, preserves that in-flight Message and cancels the other recipient without creating another Message",
      );
    } finally {
      await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "${sqlName}" ON messages`);
      await db.$executeRawUnsafe(`DROP FUNCTION IF EXISTS "${sqlName}"()`);
      await db.$executeRawUnsafe(`DROP SEQUENCE IF EXISTS "${sqlName}_sequence"`);
    }
    const ambiguous = await campaign("AMBIGUOUS-S7");
    for (let i = 0; i < 100; i++) {
      const row = await db.message.findFirst({ where: { campaignId: ambiguous.id } });
      if (row?.status === "FAILED") break;
      await delay(50);
    }
    const unknown = await db.message.findFirstOrThrow({ where: { campaignId: ambiguous.id } });
    assert.equal(unknown.status, "FAILED");
    assert.match(unknown.providerErrorCode ?? "", /UNKNOWN/);
    assert.equal(
      providerMessages.filter((m) => m.text.includes("AMBIGUOUS-S7 " + suffix)).length,
      1,
    );
    checks.push(
      "compiled Campaign API/worker, real BullMQ and synthetic HTTP Evolution provider send one message; accepted request with lost response becomes UNKNOWN and is not blindly resent",
    );
    const deniedActor = await db.user.create({
      data: {
        email: `no-rights-${suffix}@architecture.invalid`,
        name: "No rights",
        passwordHash: "not-login",
      },
    });
    const deniedRole = await db.role.create({
      data: { tenantId: a.tenant.id, key: "no-rights-" + suffix, name: "No rights" },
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
    const noRights = await new JwtService().signAsync(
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
      { privateKey, algorithm: "RS256", issuer: "trixus-identity", expiresIn: 900 },
    );
    const routeSources = [
      "conversations/conversations.controller",
      "conversations/contact-actions.controller",
      "conversations/messages.controller",
      "conversations/groups.controller",
      "leads/leads.controller",
      "quick-replies/quick-replies.controller",
      "messaging/messaging-connections.controller",
      "campaigns/campaigns.controller",
    ];
    const routeMatrix = routeSources.flatMap((file) => {
      const code = readFileSync(resolve(__dirname, "../src", file + ".ts"), "utf8"),
        prefix = /@Controller\((?:"([^"]*)")?\)/.exec(code)?.[1] ?? "";
      return [...code.matchAll(/@(Get|Post|Patch|Delete)\((?:"([^"]*)")?\)/g)].map((m) => ({
        method: m[1].toUpperCase(),
        path: "/" + [prefix, m[2]].filter(Boolean).join("/"),
        service: file.startsWith("campaigns/") ? campaigns.url : api.url,
      }));
    });
    assert.equal(routeMatrix.length, 82);
    for (const route of routeMatrix) {
      const path = route.path.replace(/:[A-Za-z]+/g, a.conversation.id),
        body = route.method === "GET" ? undefined : {};
      assert.equal(
        (await request(route.service, null, route.method, path, body)).status,
        401,
        "anonymous " + route.path,
      );
      assert.equal(
        (await request(route.service, noRights, route.method, path, body)).status,
        403,
        "permission " + route.path,
      );
      assert.equal(
        (await request(route.service, revoked.token, route.method, path, body)).status,
        401,
        "revoked " + route.path,
      );
    }
    assert.equal(
      providerMessages.filter((m) => m.text.includes("AMBIGUOUS-S7 " + suffix)).length,
      1,
    );
    checks.push(
      "all 82 Chat/channel/Campaign business routes tested over real HTTP for anonymous, no-permission and revoked-session rejection (246 negatives); no second ambiguous external send",
    );
    await db.rolePermission.createMany({
      data: ["conversations.read", "messages.send", "chat.conversations.view_all_active"].map(
        (permissionId) => ({
          roleId: deniedRole.id,
          permissionId,
        }),
      ),
    });
    await db.role.update({
      where: { id: deniedRole.id },
      data: {
        metadata: { chatScopes: [{ connectionId: evo.id, departmentIds: [a.department.id] }] },
      },
    });
    assert.equal(
      (await request(api.url, noRights, "GET", `/conversations/${a.conversation.id}/messages`))
        .status,
      404,
    );
    const otherDepartment = await db.department.create({
      data: { tenantId: a.tenant.id, name: "Other synthetic scope" },
    });
    await db.role.update({
      where: { id: deniedRole.id },
      data: {
        metadata: {
          chatScopes: [{ connectionId: a.connection.id, departmentIds: [otherDepartment.id] }],
        },
      },
    });
    assert.equal(
      (await request(api.url, noRights, "GET", `/conversations/${a.conversation.id}/messages`))
        .status,
      404,
    );
    await db.role.update({
      where: { id: deniedRole.id },
      data: {
        metadata: {
          chatScopes: [{ connectionId: a.connection.id, departmentIds: [a.department.id] }],
        },
      },
    });
    assert.equal(
      (await request(api.url, noRights, "GET", `/conversations/${a.conversation.id}/messages`))
        .status,
      200,
    );
    checks.push(
      "same-tenant custom profile with read/send permissions is denied outside its instance and department; matching both scopes restores access",
    );
    const eventExit = once(events.process, "exit");
    events.process.send("close");
    await eventExit;
    const retainedEvent = await producer.record({ tenantId: a.tenant.id }, "contact.updated", {
      tenantId: a.tenant.id,
      contactId: a.contact.id,
      reason: "restart-proof",
    });
    assert.equal(
      (await db.outboxEvent.findUniqueOrThrow({ where: { id: retainedEvent.id } })).status,
      "PENDING",
    );
    allowed.disconnect();
    const resumed = await connect(active.token);
    const replayed = once(resumed, "contact.updated");
    await launch("realtime-processor");
    const [replayedEnvelope] = await Promise.race([
      replayed,
      delay(5000).then(() => {
        throw Error("Persisted intent after dispatcher restart timeout");
      }),
    ]);
    assert.equal(replayedEnvelope.eventId, retainedEvent.id);
    assert.equal(
      (await request(api.url, active.token, "GET", `/conversations/${a.conversation.id}/messages`))
        .status,
      200,
    );
    checks.push(
      "persisted PENDING realtime intent survives dispatcher shutdown; a reconnected authenticated socket receives the same durable eventId after processor restart and can refetch authoritative conversation state",
    );
    const chatExit = once(api.process, "exit");
    api.process.send("close");
    await chatExit;
    const ticket = await db.ticket.create({
      data: {
        tenantId: a.tenant.id,
        number: 1,
        protocol: "TRANSPORT-PROOF",
        title: "Pure transport",
        descriptionText: "Synthetic",
        descriptionHtmlSanitized: "<p>Synthetic</p>",
      },
    });
    const ticketPort = new TicketEventOutbox(
      db as never,
      new ConfigService({
        TRIXUS_TICKET_EVENT_OUTBOX_ENABLED: "true",
        TRIXUS_TICKET_EVENT_BRIDGE_URL: transport.url,
        TRIXUS_TICKET_EVENT_BRIDGE_SECRET: bridgeSecret,
        TRIXUS_DIRECTORY_BRIDGE_SECRET: bridgeSecret,
      }),
    );
    await db.$transaction((tx) =>
      ticketPort.record(tx, "publishTicketCreated", { tenantId: a.tenant.id, ticketId: ticket.id }),
    );
    const ticketEvent = once(resumed, "ticket.created");
    await ticketPort.processPending();
    await Promise.race([
      ticketEvent,
      delay(5000).then(() => {
        throw Error("Ticket event without Chat timeout");
      }),
    ]);
    checks.push(
      "Ticket event emitted by pure realtime service with Chat API stopped; existing socket remains alive",
    );
    for (const child of children) {
      if (child.connected) child.send("close");
    }
    for (const child of children) {
      if (child.exitCode === null && child.signalCode === null) {
        const [code] = await Promise.race([
          once(child, "exit"),
          delay(5000).then(() => {
            throw Error("Normal service shutdown exceeded five seconds");
          }),
        ]);
        assert.equal(code, 0);
      }
    }
    console.log(
      JSON.stringify({
        result: "CHAT_SEPARATE_PROCESS_CORE_PASSED",
        checks,
        loadReport,
        scope:
          "Disposable PostgreSQL/Redis, compiled services, real Socket.IO and synthetic development/Evolution fixtures; no current environment, live delivery certification, SQL row isolation or consumer cutover",
      }),
    );
  } finally {
    for (const socket of sockets) socket.disconnect();
    for (const child of children) {
      if (child.connected) child.send("close");
      if (child.exitCode === null && child.signalCode === null) {
        await Promise.race([once(child, "exit"), delay(5000).then(() => child.kill("SIGKILL"))]);
      }
    }
    await new Promise<void>((r) => fake.close(() => r()));
    await db.$disconnect();
  }
}
void (process.argv.includes("--service") ? child() : main()).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
