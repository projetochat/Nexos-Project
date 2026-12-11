import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { TicketPortalEmailOutbox } from "../src/tickets/ticket-portal-email.outbox";
import { PlanEntitlementService } from "../src/platform/plan-entitlement.service";
import "reflect-metadata";
import assert from "node:assert/strict";
import { fork, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { createRequire } from "node:module";
import { randomUUID, randomBytes, generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { JwtService } from "@nestjs/jwt";
import { PrismaClient } from "../src/generated/prisma";
import { seedTenantRoles } from "../src/platform/tenant-role-seed";
import { ControlEntitlementsService } from "../src/control/control-entitlements.service";
import { CONTROL_FEATURE_KEYS, CONTROL_LIMIT_KEYS } from "../src/control/control-policy";
import {
  assertTicketsSchema,
  ticketsProfileStatements,
} from "../../scripts/architecture/tickets-db-profile.mjs";
import {
  assertTicketsProcessorSchema,
  ticketsProcessorProfileStatements,
} from "../../scripts/architecture/tickets-processor-db-profile.mjs";
const load = createRequire(__filename);
function guard() {
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/trixus_test_architecture");
  assert.match(process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN ?? "", /^[0-9a-f]{48}$/);
}
async function child() {
  guard();
  assert.equal(process.env.JWT_SECRET, undefined);
  assert.equal(process.env.TRIXUS_JWT_PRIVATE_KEY, undefined);
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = async (input, options) => {
    if (String(input) === "https://api.resend.com/emails") {
      if (process.env.TRIXUS_PROOF_HOLD_EMAIL === "true") {
        process.send?.({ heldEmail: true });
        return await new Promise<never>(() => {});
      }
      return fetchOriginal(process.env.TRIXUS_PROOF_EMAIL_PROVIDER_URL!, options);
    }
    return fetchOriginal(input, options);
  };
  const processor = process.argv.includes("--processor"),
    name = processor ? "tickets-processor" : "tickets";
  const folder = resolve(__dirname, "../dist-services", name);
  const { startServiceApplication } = load(
    resolve(folder, "service-composition/http-application.js"),
  );
  const domain = load(resolve(folder, `service-composition/${name}.module.js`));
  let proofComposition = domain.TicketsApiModule;
  if (processor) {
    // Synthetic admission only inside this already guarded disposable proof; not a lease test.
    @Module({ imports: [domain.TicketsProcessorModule.register(() => true)] })
    class ProofTicketsProcessorModule {}
    proofComposition = ProofTicketsProcessorModule;
  }
  const app = await startServiceApplication(
    proofComposition,
    0,
    "verifier",
    { bodyLimit: "100mb", urlencoded: true },
  );
  process.send?.({ url: await app.getUrl() });
  process.on("message", (value) => {
    if (value === "close") void app.close().then(() => process.disconnect());
  });
}
async function main() {
  guard();
  const db = new PrismaClient(),
    children: ChildProcess[] = [],
    roles: string[] = [];
  let workerDb: PrismaClient | undefined;
  const suffix = randomUUID(),
    trigger = "ticket_email_" + suffix.replaceAll("-", "");
  let triggerInstalled = false;
  const accepted = new Map<string, { body: string; id: string }>();
  let attempts = 0,
    providerMode: "disconnect" | "normal" | "reject" = "disconnect";
  const provider = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk.toString();
    assert.ok(body.length < 131072);
    const key = req.headers["idempotency-key"];
    assert.equal(typeof key, "string");
    attempts++;
    if (providerMode === "reject") {
      res.writeHead(503);
      res.end("unavailable");
      return;
    }
    const existing = accepted.get(key as string);
    if (existing) {
      assert.equal(body, existing.body);
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ id: existing.id }));
      return;
    }
    const record = { body, id: randomUUID() };
    accepted.set(key as string, record);
    if (providerMode === "disconnect") {
      providerMode = "normal";
      res.destroy();
      return;
    }
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ id: record.id }));
  });
  async function waitFor<T>(read: () => Promise<T>, accept: (value: T) => boolean): Promise<T> {
    for (let count = 0; count < 100; count++) {
      const value = await read();
      if (accept(value)) return value;
      await delay(50);
    }
    throw Error("Bounded synthetic delivery observation timed out");
  }
  try {
    const [target] = await db.$queryRaw<
      Array<{ database: string; marker: string }>
    >`SELECT current_database() AS database, current_setting('trixus.architecture_disposable', true) AS marker`;
    assert.equal(target.database, "trixus_test_architecture");
    assert.equal(target.marker, process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN);
    const schema = readFileSync(resolve(__dirname, "../prisma/schema.prisma"), "utf8");
    assertTicketsSchema(schema);
    assertTicketsProcessorSchema(schema);
    const actor = await db.user.create({
      data: {
        email: `delivery-${suffix}@architecture.invalid`,
        name: "Delivery actor",
        passwordHash: "not-login",
        platformRole: "ADMIN",
      },
    });
    const tenant = await db.tenant.create({
      data: { slug: `delivery-${suffix}`, name: "Delivery proof" },
    });
    const initial = await seedTenantRoles(db as never, tenant.id);
    await new ControlEntitlementsService(db as never).save(
      tenant.id,
      {
        expectedRevision: 0,
        mode: "legacy",
        reason: "Disposable delivery fixture",
        features: Object.fromEntries(CONTROL_FEATURE_KEYS.map((key) => [key, key !== "chat"])),
        limits: Object.fromEntries(CONTROL_LIMIT_KEYS.map((key) => [key, 100000000])),
      },
      { userId: actor.id, platformRole: "ADMIN" } as never,
    );
    await db.tenantOnboarding.create({
      data: { tenantId: tenant.id, status: "COMPLETED", completedAt: new Date() },
    });
    const membership = await db.tenantMembership.create({
      data: { tenantId: tenant.id, userId: actor.id, roleId: initial.tenant_admin.id },
    });
    const session = await db.authSession.create({
      data: {
        tenantId: tenant.id,
        userId: actor.id,
        membershipId: membership.id,
        expiresAt: new Date(Date.now() + 900000),
      },
    });
    const customer = await db.customer.create({
      data: { tenantId: tenant.id, name: "Synthetic customer" },
    });
    const branch = await db.customerBranch.create({
      data: {
        tenantId: tenant.id,
        customerId: customer.id,
        name: "Main",
        city: "Proof",
        state: "SP",
      },
    });
    const contact = await db.contact.create({
      data: {
        tenantId: tenant.id,
        customerId: customer.id,
        email: `portal-${suffix}@architecture.invalid`,
        name: "Synthetic contact",
        phone: "5511999999999",
        normalizedPhone: "5511999999999",
      },
    });
    const access = await db.customerPortalAccess.create({
      data: {
        tenantId: tenant.id,
        customerId: customer.id,
        contactId: contact.id,
        login: contact.email!,
        accessProfile: "FULL_ACCESS",
        branchId: branch.id,
        active: false,
      },
    });
    const keys = generateKeyPairSync("rsa", { modulusLength: 2048 }),
      privateKey = keys.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
      publicKey = keys.publicKey.export({ type: "spki", format: "pem" }).toString();
    const token = await new JwtService().signAsync(
      {
        sub: actor.id,
        tenantId: tenant.id,
        membershipId: membership.id,
        roleId: initial.tenant_admin.id,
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
    await db.$executeRaw`REVOKE TEMP ON DATABASE trixus_test_architecture FROM PUBLIC`;
    async function credential(processor: boolean) {
      const role = `trixus_tickets_${processor ? "processor_" : ""}${randomBytes(6).toString("hex")}`,
        password = randomBytes(32).toString("hex");
      roles.push(role);
      await db.$executeRawUnsafe(
        `CREATE ROLE "${role}" LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '${password}'`,
      );
      const sql = processor
        ? ticketsProcessorProfileStatements({
            role,
            database: "trixus_test_architecture",
            acknowledgeTicketsProcessorAuthority: true,
          })
        : ticketsProfileStatements({
            role,
            database: "trixus_test_architecture",
            acknowledgeTicketsAuthority: true,
          });
      await db.$transaction(
        async (tx) => {
          for (const statement of sql) await tx.$executeRawUnsafe(statement);
        },
        { timeout: 30000 },
      );
      const url = new URL(process.env.DATABASE_URL!);
      url.username = role;
      url.password = password;
      return url.toString();
    }
    const apiUrl = await credential(false),
      workerUrl = await credential(true);
    workerDb = new PrismaClient({ datasourceUrl: workerUrl });
    await new Promise<void>((resolve) => provider.listen(0, "127.0.0.1", resolve));
    const providerUrl = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;
    const encryptionKeys = JSON.stringify({ proof: randomBytes(32).toString("base64") });
    async function launch(processor: boolean, hold = false) {
      const env = {
        ...process.env,
        DATABASE_URL: processor ? workerUrl : apiUrl,
        TRIXUS_TEST_DATABASE_URL: processor ? workerUrl : apiUrl,
        TRIXUS_AUTH_TOKEN_ROLE: "verifier",
        TRIXUS_JWT_ASYMMETRIC_ENABLED: "true",
        TRIXUS_JWT_PUBLIC_KEY: publicKey,
        TRIXUS_REALTIME_ENABLED: "false",
        TRIXUS_REALTIME_REDIS_ADAPTER_ENABLED: "false",
        TRIXUS_TICKETS_PROCESSORS_ENABLED: processor ? "true" : "false",
        RESEND_API_KEY: "synthetic-not-a-provider-key",
        TRIXUS_EMAIL_FROM: "Trixus <sender@architecture.invalid>",
        TRIXUS_TICKETS_DELIVERY_KEYS_JSON: encryptionKeys,
        TRIXUS_TICKETS_DELIVERY_ACTIVE_KEY_ID: "proof",
        TRIXUS_PROOF_HOLD_EMAIL: String(hold),
        TRIXUS_PROOF_EMAIL_PROVIDER_URL: providerUrl,
        TRIXUS_STORAGE_LOCAL_PATH: "/tmp/ticket-delivery-" + suffix,
      };
      for (const name of ["JWT_SECRET", "JWT_REFRESH_SECRET", "TRIXUS_JWT_PRIVATE_KEY"])
        delete env[name];
      const processChild = fork(__filename, ["--child", ...(processor ? ["--processor"] : [])], {
        env,
        stdio: ["ignore", "ignore", "inherit", "ipc"],
      });
      children.push(processChild);
      const [{ url }] = (await Promise.race([
        once(processChild, "message"),
        once(processChild, "exit").then(() => {
          throw Error("Delivery process exited before boot");
        }),
        new Promise<never>((_, reject) => {
          const timer = setTimeout(() => reject(Error("Delivery boot timeout")), 20000);
          timer.unref();
        }),
      ])) as [{ url: string }];
      return { process: processChild, url };
    }
    const api = await launch(false, true),
      held = once(api.process, "message");
    const requestInvite = (base: string) =>
      fetch(base + `/api/tickets/portal/contacts/${contact.id}/invitations`, {
        method: "POST",
        headers: { Authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({ customerId: customer.id }),
      });
    const pendingRequest = requestInvite(api.url).catch(() => null);
    await Promise.race([
      held,
      pendingRequest.then((response) => {
        throw Error("Invitation completed before the crash point: " + response?.status);
      }),
      new Promise<never>((_, reject) => {
        const timer = setTimeout(() => reject(Error("Delivery crash point timeout")), 5000);
        timer.unref();
      }),
    ]);
    const event = await db.outboxEvent.findFirstOrThrow({
      where: { tenantId: tenant.id, type: "ticket.portal.email.requested" },
    });
    assert.equal(event.status, "PROCESSING");
    assert.equal(attempts, 0);
    assert.equal(JSON.stringify(event.payload).includes(contact.email!), false);
    const apiExit = once(api.process, "exit");
    api.process.kill("SIGKILL");
    await apiExit;
    assert.equal(await pendingRequest, null);
    await db.outboxEvent.update({
      where: { id: event.id },
      data: { processingAt: new Date(Date.now() - 301000) },
    });
    const worker = await launch(true);
    await waitFor(
      () => db.outboxEvent.findUniqueOrThrow({ where: { id: event.id } }),
      (value) => value.status === "FAILED",
    );
    assert.equal(attempts, 1);
    assert.equal(accepted.size, 1);
    await db.outboxEvent.update({
      where: { id: event.id },
      data: { updatedAt: new Date(Date.now() - 61000) },
    });
    await waitFor(
      () => db.outboxEvent.findUniqueOrThrow({ where: { id: event.id } }),
      (value) => value.status === "PROCESSED",
    );
    assert.equal(attempts, 2);
    assert.equal(accepted.size, 1);
    const invitation = await db.userInvitation.findFirstOrThrow({
      where: { tenantId: tenant.id, contactId: contact.id },
    });
    assert.equal(invitation.status, "PENDING");
    const activeApi = await launch(false);
    providerMode = "disconnect";
    const beforeUncertain = attempts,
      acceptedBeforeUncertain = accepted.size;
    const uncertain = await requestInvite(activeApi.url);
    assert.equal(uncertain.status, 201, await uncertain.clone().text());
    const uncertainResponse = (await uncertain.json()) as {
      id: string;
      delivery: { queued?: boolean };
    };
    assert.equal(uncertainResponse.delivery.queued, true);
    const uncertainInvite = await db.userInvitation.findUniqueOrThrow({
      where: { id: uncertainResponse.id },
    });
    assert.equal(uncertainInvite.status, "PENDING");
    const originalExpiry = uncertainInvite.expiresAt.getTime();
    const uncertainEvent = await db.outboxEvent.findFirstOrThrow({
      where: { tenantId: tenant.id, aggregateId: `tickets:portal-email:${uncertainInvite.id}` },
    });
    assert.equal(uncertainEvent.status, "FAILED");
    await db.outboxEvent.update({
      where: { id: uncertainEvent.id },
      data: { updatedAt: new Date(Date.now() - 61000) },
    });
    await waitFor(
      () => db.outboxEvent.findUniqueOrThrow({ where: { id: uncertainEvent.id } }),
      (value) => value.status === "PROCESSED",
    );
    assert.equal(attempts, beforeUncertain + 2);
    assert.equal(accepted.size, acceptedBeforeUncertain + 1);
    assert.equal(
      (
        await db.userInvitation.findUniqueOrThrow({ where: { id: uncertainInvite.id } })
      ).expiresAt.getTime(),
      originalExpiry,
    );
    providerMode = "reject";
    const beforeReject = attempts;
    const rejected = await requestInvite(activeApi.url);
    assert.equal(rejected.status, 400, await rejected.clone().text());
    const revoked = await db.userInvitation.findFirstOrThrow({
      where: { tenantId: tenant.id, contactId: contact.id },
      orderBy: { createdAt: "desc" },
    });
    assert.equal(revoked.status, "REVOKED");
    assert.equal(attempts, beforeReject + 1);
    const revokedEvent = await db.outboxEvent.findFirstOrThrow({
      where: { tenantId: tenant.id, aggregateId: `tickets:portal-email:${revoked.id}` },
    });
    await db.outboxEvent.update({
      where: { id: revokedEvent.id },
      data: { updatedAt: new Date(Date.now() - 61000) },
    });
    await waitFor(
      () => db.outboxEvent.findUniqueOrThrow({ where: { id: revokedEvent.id } }),
      (value) => value.status === "PROCESSED",
    );
    assert.equal(attempts, beforeReject + 1);
    const invitationsBefore = await db.userInvitation.count({ where: { tenantId: tenant.id } });
    await db.customerPortalAccess.update({ where: { id: access.id }, data: { active: true } });
    await db.$executeRawUnsafe(
      `CREATE FUNCTION "${trigger}"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."tenantId" = '${tenant.id}' AND NEW.type = 'ticket.portal.email.requested' THEN RAISE EXCEPTION 'synthetic email intent failure'; END IF; RETURN NEW; END $$`,
    );
    await db.$executeRawUnsafe(
      `CREATE TRIGGER "${trigger}" BEFORE INSERT ON outbox_events FOR EACH ROW EXECUTE FUNCTION "${trigger}"()`,
    );
    triggerInstalled = true;
    assert.equal((await requestInvite(activeApi.url)).status, 500);
    assert.equal(
      await db.userInvitation.count({ where: { tenantId: tenant.id } }),
      invitationsBefore,
    );
    assert.equal(
      (await db.customerPortalAccess.findUniqueOrThrow({ where: { id: access.id } })).active,
      true,
    );
    assert.equal(attempts, beforeReject + 1);
    for (const query of [
      'SELECT "passwordHash" FROM users LIMIT 0',
      "UPDATE tickets SET title=title WHERE false",
      "UPDATE user_invitations SET status=status WHERE false",
      "DELETE FROM outbox_events WHERE false",
      "INSERT INTO tickets DEFAULT VALUES",
    ])
      await assert.rejects(workerDb.$queryRawUnsafe(query), /permission denied|42501/i);
    const exit = once(worker.process, "exit");
    worker.process.send("close");
    const [code] = await Promise.race([
      exit,
      delay(5000).then(() => {
        throw Error("Worker shutdown timeout");
      }),
    ]);
    assert.equal(code, 0);
    const leaseA = new Date(),
      leaseB = new Date(leaseA.getTime() + 1000);
    await db.outboxEvent.update({
      where: { id: event.id },
      data: { status: "PROCESSING", processingAt: leaseA, attempts: 10 },
    });
    let release!: () => void, entered!: () => void;
    const providerEntered = new Promise<void>((resolve) => (entered = resolve)),
      heldProvider = new Promise<void>((resolve) => (release = resolve));
    const stalePort = new TicketPortalEmailOutbox(
      workerDb as never,
      new ConfigService({
        TRIXUS_TICKETS_DELIVERY_KEYS_JSON: encryptionKeys,
        TRIXUS_TICKETS_DELIVERY_ACTIVE_KEY_ID: "proof",
      }),
      {
        sendPreparedCustomerPortalInvitation: async () => {
          entered();
          await heldProvider;
          return { delivered: true, provider: "resend", messageId: "stale-proof" };
        },
      } as never,
      new PlanEntitlementService(workerDb as never),
    );
    const staleDelivery = stalePort.deliverRecorded({
      id: event.id,
      processingAt: leaseA,
      attempts: 10,
    });
    await Promise.race([
      providerEntered,
      delay(5000).then(() => {
        throw Error("Stale lease provider boundary timeout");
      }),
    ]);
    await db.outboxEvent.update({
      where: { id: event.id },
      data: { status: "PROCESSING", processingAt: leaseB, attempts: 11 },
    });
    release();
    await staleDelivery;
    const retainedLease = await db.outboxEvent.findUniqueOrThrow({ where: { id: event.id } });
    assert.equal(retainedLease.status, "PROCESSING");
    assert.equal(retainedLease.processingAt?.getTime(), leaseB.getTime());
    assert.equal(retainedLease.attempts, 11);
    await db.outboxEvent.update({
      where: { id: event.id },
      data: { status: "PROCESSING", processingAt: new Date(Date.now() - 301000), attempts: 25 },
    });
    await stalePort.processPending(0);
    const exhausted = await db.outboxEvent.findUniqueOrThrow({ where: { id: event.id } });
    assert.equal(exhausted.status, "FAILED");
    assert.equal(exhausted.lastError, "MANUAL_RECONCILIATION_REQUIRED_EXHAUSTED_LEASE");
    process.stdout.write(
      JSON.stringify({
        result: "TICKETS_DURABLE_EMAIL_PASSED",
        checks: [
          "compiled API killed after committing encrypted intent, before provider IO; separate compiled processor recovers initial lease",
          "real synthetic HTTP provider accepts then disconnects; stable key and frozen body recover receipt with exactly one accepted message",
          "dedicated API/processor SQL credentials; processor denied five API/account/ticket insertion and outbox deletion operations",
          "D-L06-EMAIL-01: uncertain first API send keeps invitation pending, stable provider retry confirms one accepted email without extending original expiry; explicit rejection on both channels still revokes",
          "real outbox insertion fault rolls back invitation/access changes before external effects",
          "worker shutdown completes cleanly",
        ],
        realEmailSent: false,
        limitation:
          "Synthetic provider implements the documented idempotency subset; no live provider or end-recipient delivery certification",
      }) + "\n",
    );
  } finally {
    for (const processChild of children) {
      if (processChild.connected) processChild.send("close");
    }
    for (const processChild of children) {
      if (processChild.exitCode === null && processChild.signalCode === null)
        await Promise.race([
          once(processChild, "exit"),
          delay(5000).then(() => {
            processChild.kill("SIGKILL");
          }),
        ]);
    }
    if (triggerInstalled)
      await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "${trigger}" ON outbox_events`);
    await db.$executeRawUnsafe(`DROP FUNCTION IF EXISTS "${trigger}"()`);
    await workerDb?.$disconnect();
    for (const role of roles.reverse()) {
      await db.$executeRawUnsafe(`DROP OWNED BY "${role}"`);
      await db.$executeRawUnsafe(`DROP ROLE "${role}"`);
    }
    await db.$disconnect();
    provider.closeAllConnections();
    await new Promise<void>((resolve) => provider.close(() => resolve()));
  }
}
void (process.argv.includes("--child") ? child() : main()).catch((error) => {
  process.stderr.write(String(error.stack ?? error) + "\n");
  process.exitCode = 1;
});
