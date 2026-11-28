import { MessagingMediaStorageService } from "../src/messaging/media/messaging-media-storage.service";
import {
  MessagingOutboundQueue,
  RedisConnectionFactory,
  outboundJobId,
} from "../src/queue/messaging-outbound.queue";
import "reflect-metadata";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { generateKeyPairSync, randomBytes, createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { PrismaClient, Prisma } from "../src/generated/prisma";
import { JwtService } from "@nestjs/jwt";
import { processingProofDatabase } from "./processing-proof-profile";
import { processorOwnershipStatements } from "../../scripts/architecture/processor-ownership-profile.mjs";
import { provisionProcessor } from "../src/processing/ownership-operator";
import { seedTenantRoles } from "../src/platform/tenant-role-seed";
import { ControlEntitlementsService } from "../src/control/control-entitlements.service";
import { CONTROL_FEATURE_KEYS, CONTROL_LIMIT_KEYS } from "../src/control/control-policy";
import { readFileSync } from "node:fs";
import { verifyRuntimeArtifact } from "./service-runtime-launcher.mjs";
import { workerFlags } from "../../scripts/architecture/service-runtime-contract.mjs";
import { TasksService } from "../src/tasks/tasks.service";
import { TaskSmtpService } from "../src/tasks/task-smtp";
import { PlanEntitlementService } from "../src/platform/plan-entitlement.service";
import { ConfigService } from "@nestjs/config";

type Admission = {
  service: string;
  business: string;
  businessRole: string;
  ownership: string;
  ownershipRole: string;
  epoch: number;
  version: string;
  path: string;
};
type Running = { process: ChildProcess; url: string; admission: Admission };
async function main() {
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  const target = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(target.hostname, "127.0.0.1");
  assert.equal(target.pathname, "/trixus_test_architecture");
  const db = new PrismaClient();
  const children: ChildProcess[] = [];
  let outboundQueue: MessagingOutboundQueue | undefined;
  const services = JSON.parse(readFileSync("/app/backend/services.manifest.json", "utf8")).services;
  const lanesFor = (service: string): string[] =>
    services[service].processorLanes ?? services[service].ownershipLanes;
  const keys = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  const artifactPaths: Record<string, string> = {
    old: "old-directory",
    new: "new-directory",
    subscriptions: "subscriptions",
    "worker-old": "old-tasks",
    "worker-new": "new-tasks",
    "outbound-old": "old-outbound",
    "outbound-new": "new-outbound",
  };
  const versions = Object.fromEntries(
    Object.entries(artifactPaths).map(([key, suffix]) => {
      const path = `/app/backend/proof-${suffix}`;
      const manifest = verifyRuntimeArtifact(path);
      const expected = key.startsWith("outbound-")
        ? "chat-outbound"
        : key.startsWith("worker-")
          ? "tasks-processor"
          : key === "subscriptions"
            ? "subscriptions"
            : "directory";
      assert.equal(manifest.service, expected);
      assert.equal(manifest.entry, `service-composition/${expected}.main.js`);
      return [
        key,
        {
          path,
          sha: createHash("sha256")
            .update(readFileSync(path + "/artifact-manifest.json"))
            .digest("hex"),
        },
      ];
    }),
  );
  assert.notEqual(
    versions.old.sha,
    versions.new.sha,
    "Directory proof requires different actual versions",
  );
  assert.notEqual(
    versions["worker-old"].sha,
    versions["worker-new"].sha,
    "Worker proof requires different actual versions",
  );
  assert.notEqual(
    versions["outbound-old"].sha,
    versions["outbound-new"].sha,
    "Queue worker proof requires different actual versions",
  );
  let token: string;
  try {
    const [marker] = await db.$queryRaw<
      Array<{ marker: string }>
    >`SELECT current_setting('trixus.architecture_disposable',true) marker`;
    assert.equal(marker.marker, process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN);
    assert.match(marker.marker, /^[a-f0-9]{48}$/);
    assert.equal(await db.tenant.count(), 0);
    async function admission(
      service: string,
      epoch: number,
      artifact: { path: string; sha: string },
      previous?: Admission,
    ): Promise<Admission> {
      const business = new URL(await processingProofDatabase(db, service));
      business.searchParams.set("connection_limit", "2");
      const role = "trixus_processor_owner_frontiers_" + randomBytes(6).toString("hex"),
        password = randomBytes(24).toString("hex");
      await db.$executeRawUnsafe(
        `CREATE ROLE "${role}" LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '${password}'`,
      );
      for (const sql of processorOwnershipStatements({
        role,
        database: "trixus_test_architecture",
      }))
        await db.$executeRawUnsafe(sql);
      const owner = new URL(target);
      owner.username = role;
      owner.password = password;
      owner.searchParams.set("connection_limit", "1");
      if (previous)
        for (const retired of [previous.ownershipRole, previous.businessRole]) {
          await db.$executeRawUnsafe(`ALTER ROLE "${retired}" NOLOGIN`);
          const [sessions] = await db.$queryRaw<Array<{ count: bigint }>>(
            Prisma.sql`SELECT count(*) FROM pg_stat_activity WHERE usename=${retired}`,
          );
          assert.equal(sessions.count, 0n);
        }
      for (const lane of lanesFor(service))
        await provisionProcessor(db, {
          lane,
          ownerId: service,
          epoch: BigInt(epoch),
          sqlRole: role,
          versions: [artifact.sha],
          retiredRoles: previous ? [previous.ownershipRole, previous.businessRole] : [],
          retirementReceipt: createHash("sha256")
            .update(
              JSON.stringify({
                service,
                epoch,
                previousStopped: Boolean(previous),
                syntheticFresh: !previous,
              }),
            )
            .digest("hex"),
          freshInstall: !previous,
        });
      return {
        service,
        business: business.toString(),
        businessRole: business.username,
        ownership: owner.toString(),
        ownershipRole: role,
        epoch,
        version: artifact.sha,
        path: artifact.path,
      };
    }
    const original = await admission("directory", 1, versions.old);
    const independent = await admission("subscriptions", 1, versions.subscriptions);
    const initialWorker = await admission("tasks-processor", 1, versions["worker-old"]);
    const outboundBeforeAdmission = await admission("chat-outbound", 1, versions["outbound-old"]);
    const tenant = await db.tenant.create({
      data: { name: "Independent proof", slug: "independent-" + randomBytes(8).toString("hex") },
    });
    const roles = await seedTenantRoles(db as never, tenant.id);
    const user = await db.user.create({
      data: {
        email: "independent@proof.invalid",
        name: "Synthetic actor",
        passwordHash: "not-a-login-credential",
      },
    });
    const membership = await db.tenantMembership.create({
      data: { tenantId: tenant.id, userId: user.id, roleId: roles.tenant_admin.id },
    });
    await new ControlEntitlementsService(db as never).save(
      tenant.id,
      {
        expectedRevision: 0,
        mode: "legacy",
        reason: "Isolated service independence",
        features: Object.fromEntries(CONTROL_FEATURE_KEYS.map((k) => [k, true])),
        limits: Object.fromEntries(CONTROL_LIMIT_KEYS.map((k) => [k, 1000])),
      } as never,
      { userId: user.id, platformRole: "ADMIN" } as never,
    );
    const session = await db.authSession.create({
      data: {
        tenantId: tenant.id,
        userId: user.id,
        membershipId: membership.id,
        expiresAt: new Date(Date.now() + 3600000),
      },
    });
    token = await new JwtService().signAsync(
      {
        sub: user.id,
        tenantId: tenant.id,
        membershipId: membership.id,
        roleId: roles.tenant_admin.id,
        roleKey: "tenant_admin",
        platformRole: "USER",
        surface: "tenant",
        aud: "trixus-tenant",
        typ: "access",
        sid: session.id,
        iatMs: Date.now(),
      },
      {
        privateKey: keys.privateKey,
        algorithm: "RS256",
        issuer: "trixus-identity",
        expiresIn: "15m",
      },
    );
    async function boot(a: Admission): Promise<Running> {
      const env: NodeJS.ProcessEnv = {
        NODE_ENV: "test",
        PATH: process.env.PATH,
        HOME: process.env.HOME,
      };
      for (const flag of Object.values(workerFlags).flat()) env[flag] = "false";
      for (const key of [
        "JWT_SECRET",
        "JWT_REFRESH_SECRET",
        "TRIXUS_JWT_PRIVATE_KEY",
        "TRIXUS_REFRESH_KEY_RING",
        "TRIXUS_JWT_PUBLIC_KEY_RING",
        "TRIXUS_JWT_ACTIVE_KID",
      ])
        delete env[key];
      Object.assign(env, {
        TRIXUS_CONTROL_ENTITLEMENTS_ENABLED: "true",
        DATABASE_URL: a.business,
        TRIXUS_PROCESSOR_OWNERSHIP_DATABASE_URL: a.ownership,
        TRIXUS_DATABASE_POOL_MAX: "2",
        TRIXUS_PROCESSOR_OWNER_ID: a.service,
        TRIXUS_PROCESSOR_VERSION: a.version,
        TRIXUS_PROCESSOR_EPOCH: String(a.epoch),
        TRIXUS_PROCESSOR_LEASE_SECONDS: "10",
        TRIXUS_JWT_ASYMMETRIC_ENABLED: "true",
        TRIXUS_AUTH_TOKEN_ROLE: "verifier",
        TRIXUS_JWT_PUBLIC_KEY: keys.publicKey,
        TRIXUS_SERVICE_HOST: "127.0.0.1",
        TRIXUS_COMMERCIAL_SUBSCRIPTIONS_ENABLED: "true",
        TRIXUS_DIRECTORY_PORT: "0",
        TRIXUS_SUBSCRIPTIONS_PORT: "0",
        TRIXUS_TASKS_PROCESSOR_PORT: "0",
        TRIXUS_TASKS_ENABLED: "true",
        TRIXUS_TASKS_WORKER_ENABLED: a.service === "tasks-processor" ? "true" : "false",
        TASKS_SMTP_ENCRYPTION_KEY: "ab".repeat(32),
        TRIXUS_REALTIME_ENABLED: "false",
        TRIXUS_QUEUE_ENABLED: a.service === "chat-outbound" ? "true" : "false",
        REDIS_URL: "redis://127.0.0.1:6379/0",
        TRIXUS_CHAT_OUTBOUND_ENABLED: a.service === "chat-outbound" ? "true" : "false",
        TRIXUS_QUEUE_WORKER_ENABLED: a.service === "chat-outbound" ? "true" : "false",
        TRIXUS_OUTBOX_POLLER_ENABLED: "false",
        TRIXUS_MESSAGE_STORAGE_PROVIDER: "local",
        TRIXUS_MESSAGE_STORAGE_LOCAL_PATH: "/tmp/frontiers-cutover-media",
      });
      const child = spawn(process.execPath, [a.path + "/runtime-launcher.mjs"], {
        env,
        stdio: ["ignore", "pipe", "pipe"],
      });
      children.push(child);
      let output = "";
      child.stdout!.on("data", (chunk) => (output += chunk.toString()));
      child.stderr!.on("data", (chunk) => (output += chunk.toString()));
      for (let i = 0; i < 300; i++) {
        if (child.exitCode !== null)
          throw Error(
            "SERVICE_BOOT_FAILED:" +
              a.service +
              ":" +
              output
                .slice(-2200)
                .replace(/postgres(?:ql)?:\/\/[^@\s]+@/g, "postgresql://[redacted]@"),
          );
        for (const line of output.split("\n"))
          try {
            const record = JSON.parse(line);
            if (record.service === a.service && record.url)
              return { process: child, url: record.url, admission: a };
          } catch {
            /* normal Nest log */
          }
        await delay(50);
      }
      throw Error("SERVICE_BOOT_TIMEOUT:" + a.service);
    }
    async function stop(r: Running) {
      const exited = once(r.process, "exit");
      r.process.kill("SIGTERM");
      const [exitCode] = await Promise.race([
        exited,
        delay(15000).then(() => {
          throw Error("SERVICE_DRAIN_TIMEOUT");
        }),
      ]);
      assert.equal(exitCode, 0, "Service shutdown must be clean");
      for (const name of lanesFor(r.admission.service)) {
        const [lane] = await db.$queryRaw<Array<{ state: string; holderId: string | null }>>(
          Prisma.sql`SELECT state,"holderId" FROM processor_ownership WHERE lane=${name}`,
        );
        assert.equal(lane.state, "DRAINED");
        assert.equal(lane.holderId, null);
      }
    }
    async function request(r: Running, path: string, body?: unknown) {
      const response = await fetch(r.url + "/api" + path, {
        method: body ? "POST" : "GET",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(10000),
      });
      const value = await response.json();
      assert.equal(response.status, body ? 201 : 200, path + ":" + JSON.stringify(value));
      assert.ok(value && typeof value === "object" && !Array.isArray(value));
      return value as Record<string, unknown>;
    }
    let directory = await boot(original);
    const subscriptions = await boot(independent),
      independentPid = subscriptions.process.pid;
    const before = await request(directory, "/crm/customers", { name: "Before change" });
    await stop(directory);
    await request(subscriptions, "/subscriptions/products", {
      code: "DURING-CHANGE",
      name: "Independent write",
      description: "Directory stopped",
      items: [{ name: "Seats", kind: "USERS" }],
    });
    assert.equal(subscriptions.process.pid, independentPid);
    assert.equal(subscriptions.process.exitCode, null);
    const next = await admission("directory", 2, versions.new, original);
    directory = await boot(next);
    assert.equal((await request(directory, "/crm/customers/" + before.id)).id, before.id);
    const after = await request(directory, "/crm/customers", { name: "After change" });
    await stop(directory);
    const rollback = await admission("directory", 3, versions.old, next);
    directory = await boot(rollback);
    assert.equal((await request(directory, "/crm/customers/" + after.id)).id, after.id);
    await request(directory, "/crm/customers", { name: "After return" });
    assert.equal(subscriptions.process.pid, independentPid);
    assert.equal(subscriptions.process.exitCode, null);
    assert.equal((await request(subscriptions, "/subscriptions/products")).total, 1);
    const config = new ConfigService({
      TRIXUS_TASKS_ENABLED: "true",
      TASKS_SMTP_ENCRYPTION_KEY: "ab".repeat(32),
    });
    const taskApi = new TasksService(
      db as never,
      config,
      new PlanEntitlementService(db as never),
      new TaskSmtpService(config),
    );
    const taskActor = {
      tenantId: tenant.id,
      membershipId: membership.id,
      userId: user.id,
      roleId: roles.tenant_admin.id,
      roleKey: "tenant_admin",
      platformRole: "USER",
      surface: "tenant",
    } as never;
    async function pendingTask(title: string) {
      return taskApi.create(
        {
          title,
          description: "Independent worker proof",
          type: "reminder",
          assignedMembershipId: membership.id,
          priority: "medium",
          status: "active",
          recurrence: {
            frequency: "once",
            interval: 1,
            weekdays: [],
            monthDays: [],
            startAt: new Date(Date.now() + 300).toISOString(),
            timezone: "UTC",
          },
          audience: {
            mode: "contacts",
            selection: "fixed",
            contactIds: [],
            groupIds: [],
            conditions: [],
          },
          channels: {
            popup: false,
            bell: true,
            whatsapp: { enabled: false, connectionId: "", message: "", leadMinutes: 0 },
            email: { enabled: false, smtpAccountId: "", subject: "", body: "", leadMinutes: 0 },
          },
        },
        taskActor,
      );
    }
    async function delivered(id: string) {
      for (let i = 0; i < 450; i++) {
        const count = await db.notification.count({
          where: { tenantId: tenant.id, entityType: "task", entityId: id },
        });
        if (count) {
          assert.equal(count, 1);
          return;
        }
        await delay(100);
      }
      throw Error("WORKER_DELIVERY_TIMEOUT");
    }
    const taskBefore = await pendingTask("Before worker change");
    let worker = await boot(initialWorker);
    await delivered(taskBefore.id);
    await stop(worker);
    const taskDuring = await pendingTask("During worker change");
    await request(subscriptions, "/subscriptions/products", {
      code: "DURING-WORKER",
      name: "Independent worker write",
      description: "Worker stopped",
      items: [{ name: "Seats", kind: "USERS" }],
    });
    const nextWorker = await admission("tasks-processor", 2, versions["worker-new"], initialWorker);
    worker = await boot(nextWorker);
    await delivered(taskDuring.id);
    await stop(worker);
    const taskReturn = await pendingTask("During worker return");
    worker = await boot(await admission("tasks-processor", 3, versions["worker-old"], nextWorker));
    await delivered(taskReturn.id);
    assert.equal(
      await db.notification.count({
        where: {
          tenantId: tenant.id,
          entityType: "task",
          entityId: { in: [taskBefore.id, taskDuring.id, taskReturn.id] },
        },
      }),
      3,
    );
    assert.equal(subscriptions.process.pid, independentPid);
    assert.equal(subscriptions.process.exitCode, null);
    await stop(worker);
    // Real BullMQ consumer and local files, using only the built-in DEVELOPMENT transport.
    const redisUrl = new URL(process.env.REDIS_URL!);
    assert.equal(redisUrl.hostname, "127.0.0.1");
    assert.equal(redisUrl.port, "6379");
    outboundQueue = new MessagingOutboundQueue(
      new RedisConnectionFactory(
        new ConfigService({ TRIXUS_QUEUE_ENABLED: "true", REDIS_URL: redisUrl.toString() }),
      ),
    );
    assert.equal((await outboundQueue.health()).ok, true);
    process.env.TRIXUS_MESSAGE_STORAGE_PROVIDER = "local";
    process.env.TRIXUS_MESSAGE_STORAGE_LOCAL_PATH = "/tmp/frontiers-cutover-media";
    const storage = new MessagingMediaStorageService();
    const connection = await db.messagingConnection.create({
      data: {
        tenantId: tenant.id,
        name: "Queue proof",
        providerType: "DEVELOPMENT",
        status: "CONNECTED",
        serviceEnabled: true,
      },
    });
    const contact = await db.contact.create({
      data: {
        tenantId: tenant.id,
        name: "Queue recipient",
        phone: "5511999999977",
        normalizedPhone: "5511999999977",
      },
    });
    const conversation = await db.conversation.create({
      data: {
        tenantId: tenant.id,
        contactId: contact.id,
        connectionId: connection.id,
        assignedMembershipId: membership.id,
        status: "EM_ANDAMENTO",
      },
    });
    const media: Array<{ id: string; key: string; checksum: string }> = [];
    async function queueMedia(label: string) {
      const stored = await storage.storeDownloaded({
        tenantId: tenant.id,
        conversationId: conversation.id,
        body: Buffer.from("Isolated queue/file proof: " + label),
        mimeType: "text/plain",
        fileName: label + ".txt",
        messageType: "DOCUMENT",
      });
      const message = await db.message.create({
        data: {
          tenantId: tenant.id,
          conversationId: conversation.id,
          connectionId: connection.id,
          direction: "OUTBOUND",
          type: "DOCUMENT",
          status: "QUEUED",
          content: label,
          clientMessageId: "queue-proof:" + label,
          mediaStorageKey: stored.objectKey,
          mediaMimeType: stored.mimeType,
          mediaFileName: stored.fileName,
          mediaSize: stored.sizeBytes,
          mediaChecksum: stored.checksum,
          mediaState: "READY",
          queuedAt: new Date(),
        },
      });
      media.push({ id: message.id, key: stored.objectKey, checksum: stored.checksum });
      await outboundQueue!.enqueue({ tenantId: tenant.id, messageId: message.id });
      return message;
    }
    async function queueState(id: string, expected: string) {
      for (let attempt = 0; attempt < 300; attempt++) {
        const job = await outboundQueue!.getQueue().getJob(outboundJobId(id));
        if (job && (await job.getState()) === expected) return;
        await delay(50);
      }
      throw Error("REAL_QUEUE_STATE_TIMEOUT:" + expected);
    }
    async function assertMediaDelivered(id: string) {
      await queueState(id, "completed");
      const message = await db.message.findUniqueOrThrow({ where: { id } });
      assert.equal(message.status, "SENT");
      assert.equal(message.providerMessageId, "dev_" + id);
      assert.equal(message.sendAttempts, 1);
    }
    const queueBefore = await queueMedia("before-queue-change");
    let releaseLock!: () => void, lockReady!: () => void;
    const lockHeld = new Promise<void>((resolve) => (lockReady = resolve)),
      unlock = new Promise<void>((resolve) => (releaseLock = resolve));
    const heldTransaction = db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM messages WHERE id=${queueBefore.id} FOR UPDATE`;
        lockReady();
        await unlock;
      },
      { timeout: 25000 },
    );
    await lockHeld;
    let outbound: Running;
    try {
      outbound = await boot(outboundBeforeAdmission);
      await queueState(queueBefore.id, "active");
      const draining = stop(outbound);
      await delay(300);
      assert.equal(outbound.process.exitCode, null, "SIGTERM must wait for the in-flight SQL job");
      releaseLock();
      await heldTransaction;
      await draining;
    } finally {
      releaseLock();
      await heldTransaction;
    }
    await assertMediaDelivered(queueBefore.id);
    const queueDuring = await queueMedia("during-queue-change");
    await queueState(queueDuring.id, "waiting");
    const outboundNextAdmission = await admission(
      "chat-outbound",
      2,
      versions["outbound-new"],
      outboundBeforeAdmission,
    );
    outbound = await boot(outboundNextAdmission);
    await assertMediaDelivered(queueDuring.id);
    await stop(outbound);
    const queueReturn = await queueMedia("during-queue-return");
    await queueState(queueReturn.id, "waiting");
    outbound = await boot(
      await admission("chat-outbound", 3, versions["outbound-old"], outboundNextAdmission),
    );
    await assertMediaDelivered(queueReturn.id);
    await outboundQueue.enqueue({ tenantId: tenant.id, messageId: queueReturn.id });
    await assertMediaDelivered(queueReturn.id);
    for (const item of media) {
      const bytes = await storage.readObject(item.key);
      assert.equal(createHash("sha256").update(bytes).digest("hex"), item.checksum);
    }
    assert.equal(subscriptions.process.pid, independentPid);
    assert.equal(subscriptions.process.exitCode, null);
    await stop(outbound);
    await stop(directory);
    await stop(subscriptions);
    console.log(
      JSON.stringify({
        result: "SERVICE_CUTOVER_AND_RETURN_PASSED",
        target: "directory",
        independentDomain: "subscriptions",
        realCompiledEntrypoints: true,
        actualBeforeAndAfterArtifacts: versions.old.sha !== versions.new.sha,
        separateBusinessAndOwnershipCredentials: true,
        exclusiveWriters: true,
        epochs: [1, 2, 3],
        independentPidUnchanged: true,
        independentWriteWhileTargetStopped: true,
        writesReadableAfterReturn: true,
        currentEnvironmentTouched: false,
        syntheticSignedActor: true,
        uiLoginTested: false,
        workersUpdated: true,
        actualBeforeAndAfterWorkerArtifacts:
          versions["worker-old"].sha !== versions["worker-new"].sha,
        realBellDeliveries: 3,
        realBullMqDeliveries: 3,
        queuedJobsSurvivedChangeAndReturn: true,
        inFlightSigtermDrain: true,
        actualFilesChecksummedAfterChangeAndReturn: true,
        developmentTransportOnly: true,

        externalDeliveryTested: false,
      }),
    );
  } finally {
    for (const child of children) if (child.exitCode === null) child.kill("SIGKILL");
    await outboundQueue?.onModuleDestroy();
    await db.$disconnect();
  }
}
main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
