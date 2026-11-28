import "reflect-metadata";
import assert from "node:assert/strict";
import { fork, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createHash, generateKeyPairSync, randomUUID } from "node:crypto";
import { readFileSync, lstatSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { JwtService } from "@nestjs/jwt";
import { PrismaClient } from "../src/generated/prisma";
import { seedTenantRoles } from "../src/platform/tenant-role-seed";
import { ControlEntitlementsService } from "../src/control/control-entitlements.service";
import { CONTROL_FEATURE_KEYS, CONTROL_LIMIT_KEYS } from "../src/control/control-policy";

// HTTP compatibility rehearsal only: this does not bypass ownership in a deployed entrypoint.
// The factory is deliberately used in this disposable fixture; launcher/fencing acceptance is separate.
const compositions = {
  directory: ["service-composition/directory.module.js", "DirectoryModule"],
  tickets: ["service-composition/tickets.module.js", "TicketsApiModule"],
  subscriptions: ["subscriptions/subscriptions.module.js", "SubscriptionsModule"],
} as const;
type Domain = keyof typeof compositions;
const domains = Object.keys(compositions) as Domain[];
const load = createRequire(__filename);
const sha = (data: Buffer) => createHash("sha256").update(data).digest("hex");

function guard() {
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  assert.equal(
    process.env.TRIXUS_HTTP_RETURN_ISOLATION_CONFIRMED,
    "container-network-none-no-mounts",
  );
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/trixus_test_architecture");
}

async function child() {
  guard();
  const [, , , version, domain] = process.argv;
  assert.ok(version === "current" || version === "previous");
  assert.ok(domains.includes(domain as Domain));
  const root = resolve(__dirname, version === "current" ? "../dist-services" : "../l10-previous");
  const folder = resolve(root, domain);
  const [file, name] = compositions[domain as Domain];
  const { startServiceApplication } = load(
    resolve(folder, "service-composition/http-application.js"),
  );
  const app = await startServiceApplication(load(resolve(folder, file))[name], 0, "verifier");
  process.send?.({ url: await app.getUrl() });
  process.on("message", (message) => {
    if (message === "close") void app.close().then(() => process.disconnect());
  });
}

async function main() {
  guard();
  const db = new PrismaClient();
  const running = new Map<Domain, { child: ChildProcess; url: string }>();
  const checks: string[] = [];
  let report: Record<string, unknown> | undefined;
  const storage = mkdtempSync("/tmp/trixus-l10-http-return-");
  const artifacts: Array<{ domain: Domain; current: string; previous: string }> = [];
  async function stop(domain: Domain) {
    const item = running.get(domain);
    if (!item) return;
    if (item.child.exitCode !== null || item.child.signalCode !== null) {
      running.delete(domain);
      throw Error("Unexpected process termination: " + domain);
    }
    const ended = once(item.child, "exit");
    item.child.send("close");
    const timer = setTimeout(() => item.child.kill("SIGKILL"), 10000);
    try {
      const [code, signal] = await ended;
      assert.equal(code, 0);
      assert.equal(signal, null);
    } finally {
      clearTimeout(timer);
      running.delete(domain);
    }
  }
  async function cleanup() {
    const stopped = await Promise.allSettled([...running.keys()].map(stop));
    try {
      await db.$disconnect();
    } finally {
      rmSync(storage, { recursive: true, force: true });
    }
    const failures = stopped.filter((x) => x.status === "rejected");
    if (failures.length)
      throw new AggregateError(
        failures.map((x) => (x as PromiseRejectedResult).reason),
        "HTTP return cleanup failed",
      );
  }
  try {
    const [target] = await db.$queryRaw<Array<{ database: string; marker: string }>>`
      SELECT current_database() AS database, current_setting('trixus.architecture_disposable',true) AS marker`;
    assert.equal(target.database, "trixus_test_architecture");
    assert.match(process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN ?? "", /^[0-9a-f]{48}$/);
    assert.equal(target.marker, process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN);
    for (const domain of domains) {
      const current = readFileSync(
        resolve(__dirname, "../dist-services", domain, "artifact-manifest.json"),
      );
      const previous = readFileSync(
        resolve(__dirname, "../l10-previous", domain, "artifact-manifest.json"),
      );
      assert.notEqual(sha(current), sha(previous), "Two distinct preserved builds are required");
      const pinned = {
        directory: "2689dee76f42262d76e8f3360f97495786eeb5c6d64f57b41821558572008245",
        tickets: "9fe5c790b869e58c4d25f779c048822c9e16895c6ac848cd9a4a054a333a8f1d",
        subscriptions: "db6312ada7ecd5a07e2d975f2594e9f58ee271862c0a5755004857aecf2d04c4",
      };
      assert.equal(sha(previous), pinned[domain], "Expected preserved L08 build");
      const currentManifest = JSON.parse(current.toString());
      const previousManifest = JSON.parse(previous.toString());
      assert.notEqual(currentManifest.sourceFingerprint, previousManifest.sourceFingerprint);
      let changedCode = false;
      for (const [folder, manifest] of [
        ["../dist-services", currentManifest],
        ["../l10-previous", previousManifest],
      ] as const) {
        for (const file of manifest.checksums as Array<{ path: string; sha256: string }>) {
          assert.ok(
            !file.path.startsWith("/") &&
              !file.path.split("/").some((p) => p === ".." || p === "."),
          );
          const path = resolve(__dirname, folder, domain, file.path);
          assert.ok(lstatSync(path).isFile() && !lstatSync(path).isSymbolicLink());
          assert.equal(sha(readFileSync(path)), file.sha256, path);
          if (folder === "../l10-previous" && file.path.endsWith(".js")) {
            const peer = currentManifest.checksums.find(
              (x: { path: string }) => x.path === file.path,
            );
            if (peer && peer.sha256 !== file.sha256) changedCode = true;
          }
        }
        for (const required of [compositions[domain][0], "service-composition/http-application.js"])
          assert.ok(manifest.checksums.some((x: { path: string }) => x.path === required));
      }
      assert.ok(changedCode, "Distinct compiled JavaScript must be exercised");
      artifacts.push({ domain, current: sha(current), previous: sha(previous) });
    }
    const pair = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const privateKey = pair.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    const publicKey = pair.publicKey.export({ type: "spki", format: "pem" }).toString();
    const suffix = randomUUID();
    const actor = await db.user.create({
      data: {
        email: suffix + "@return.architecture.invalid",
        name: "Synthetic return actor",
        passwordHash: "unused",
      },
    });
    async function fixture(label: string) {
      const tenant = await db.tenant.create({ data: { name: label, slug: "l10-" + randomUUID() } });
      const roles = await seedTenantRoles(db as never, tenant.id);
      const membership = await db.tenantMembership.create({
        data: {
          tenantId: tenant.id,
          userId: actor.id,
          roleId: roles.tenant_admin.id,
        },
      });
      await db.tenantOnboarding.create({
        data: { tenantId: tenant.id, status: "COMPLETED", completedAt: new Date() },
      });
      await new ControlEntitlementsService(db as never).save(
        tenant.id,
        {
          expectedRevision: 0,
          mode: "legacy",
          reason: "Disposable HTTP return fixture",
          features: Object.fromEntries(CONTROL_FEATURE_KEYS.map((key) => [key, key !== "chat"])),
          limits: Object.fromEntries(
            CONTROL_LIMIT_KEYS.map((key) => [key, key === "maxStorageBytes" ? 100000000 : 100]),
          ),
        },
        { userId: actor.id, platformRole: "ADMIN" } as never,
      );
      const session = await db.authSession.create({
        data: {
          tenantId: tenant.id,
          userId: actor.id,
          membershipId: membership.id,
          expiresAt: new Date(Date.now() + 900000),
        },
      });
      const department = await db.department.findFirstOrThrow({ where: { tenantId: tenant.id } });
      const contact = await db.contact.create({
        data: {
          tenantId: tenant.id,
          name: "Return requester",
          phone: "11999999999",
          normalizedPhone: "5511999999999",
        },
      });
      const token = await new JwtService().signAsync(
        {
          sub: actor.id,
          tenantId: tenant.id,
          membershipId: membership.id,
          roleId: membership.roleId,
          roleKey: "tenant_admin",
          platformRole: "USER",
          typ: "access",
          surface: "tenant",
          aud: "trixus-tenant",
          sid: session.id,
          iatMs: Date.now(),
        },
        { privateKey, algorithm: "RS256", issuer: "trixus-identity", expiresIn: "15m" },
      );
      return { tenant, token, department, contact };
    }
    const a = await fixture("Return A"),
      b = await fixture("Return B");
    async function foreignSnapshot() {
      return {
        customers: await db.customer.findMany({
          where: { tenantId: b.tenant.id },
          orderBy: { id: "asc" },
        }),
        tickets: await db.ticket.findMany({
          where: { tenantId: b.tenant.id },
          orderBy: { id: "asc" },
        }),
        invoices: await db.commercialInvoice.findMany({
          where: { ownerTenantId: b.tenant.id },
          orderBy: { id: "asc" },
        }),
      };
    }

    async function start(domain: Domain, version: "current" | "previous") {
      const env: NodeJS.ProcessEnv = {
        PATH: "/usr/local/bin:/usr/bin:/bin",
        NODE_ENV: "test",
        DATABASE_URL: process.env.DATABASE_URL,
        TRIXUS_ARCHITECTURE_DISPOSABLE: "true",
        TRIXUS_ARCHITECTURE_RESOURCE_TOKEN: process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN,
        TRIXUS_HTTP_RETURN_ISOLATION_CONFIRMED: "container-network-none-no-mounts",
        TRIXUS_ENVIRONMENT: "staging",
        TRIXUS_SERVICE_HOST: "127.0.0.1",
        TRIXUS_STORAGE_PROVIDER: "local",
        TRIXUS_STORAGE_LOCAL_PATH: storage + "/tickets",
        TRIXUS_MESSAGE_STORAGE_PROVIDER: "local",
        TRIXUS_MESSAGE_STORAGE_LOCAL_PATH: storage + "/messages",
        TRIXUS_CONTROL_ENTITLEMENTS_ENABLED: "true",
        TRIXUS_COMMERCIAL_SUBSCRIPTIONS_ENABLED: "true",
        TRIXUS_JWT_ASYMMETRIC_ENABLED: "true",
        TRIXUS_JWT_PUBLIC_KEY: publicKey,
        TRIXUS_AUTH_TOKEN_ROLE: "verifier",
      };
      for (const flag of [
        "QUEUE_ENABLED",
        "QUEUE_WORKER_ENABLED",
        "OUTBOX_POLLER_ENABLED",
        "HISTORY_IMPORT_WORKER_ENABLED",
        "DEFERRED_REPLAY_WORKER_ENABLED",
        "REALTIME_ENABLED",
        "REALTIME_REDIS_ADAPTER_ENABLED",
        "TASKS_WORKER_ENABLED",
        "SCHEDULE_POLLER_ENABLED",
        "LOGIN_METRICS_ENABLED",
      ])
        env["TRIXUS_" + flag] = "false";
      const proc = fork(__filename, ["--child", version, domain], {
        env,
        stdio: ["ignore", "ignore", "inherit", "ipc"],
      });
      running.set(domain, { child: proc, url: "" });
      const timer = setTimeout(() => proc.kill("SIGKILL"), 30000);
      try {
        const url = await new Promise<string>((yes, no) => {
          proc.once("message", (message) => yes((message as { url: string }).url));
          proc.once("error", no);
          proc.once("exit", (code) => no(Error("Child exited before ready: " + code)));
        });
        running.set(domain, { child: proc, url });
      } finally {
        clearTimeout(timer);
      }
    }
    async function request(
      domain: Domain,
      path: string,
      method = "GET",
      body?: unknown,
      token = a.token,
      expected = method === "POST" ? 201 : 200,
    ) {
      const response = await fetch(running.get(domain)!.url + "/api" + path, {
        method,
        signal: AbortSignal.timeout(15000),
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await response.text();
      assert.equal(
        response.status,
        expected,
        domain + " " + method + " " + path + ": " + text.slice(0, 500),
      );
      return text ? JSON.parse(text) : null;
    }
    for (const domain of domains) await start(domain, "current");
    async function createRecords(f: typeof a) {
      const create = (domain: Domain, path: string, body: unknown) =>
        request(domain, path, "POST", body, f.token);
      const customer = await create("directory", "/crm/customers", {
        name: "Created by N " + suffix,
      });
      assert.match(customer.id, /^[a-f0-9-]{36}$/);
      assert.equal(typeof customer.nome, "string");
      const ticket = await create("tickets", "/tickets", {
        title: "Created by N",
        descriptionHtml: "<p>New write preserved</p>",
        requesterContactId: f.contact.id,
        departmentId: f.department.id,
      });
      const product = await create("subscriptions", "/subscriptions/products", {
        code: "N-" + suffix,
        name: "Created by N",
        description: "Return proof",
        items: [{ name: "Users", kind: "USERS" }],
      });
      const plan = await create("subscriptions", "/subscriptions/plans", {
        code: "PLAN-" + suffix,
        name: "Created by N",
        priceCents: 12990,
        composition: [
          {
            productId: product.id,
            items: [{ itemId: product.items[0].id, quantity: 1, unitPriceCents: 12990 }],
          },
        ],
        reason: "Return proof",
      });
      const contract = await create("subscriptions", "/subscriptions/contracts", {
        code: "CT-" + suffix,
        customerId: customer.id,
        planId: plan.id,
        expectedPlanRevision: 1,
        startsAt: "2026-11-05",
        amountCents: 12990,
        discountCents: 990,
        reason: "Return proof",
      });
      const invoice = await create("subscriptions", "/subscriptions/invoices", {
        contractId: contract.id,
        dueAt: "2026-11-20",
        referenceAt: "2026-11-01",
        idempotencyKey: "return-" + suffix,
        reason: "Return proof",
      });
      return { customer, ticket, plan, invoice };
    }
    await createRecords(b);
    const foreignBefore = await foreignSnapshot();
    assert.ok(
      foreignBefore.customers.length &&
        foreignBefore.tickets.length &&
        foreignBefore.invoices.length,
    );
    const { customer, ticket, plan, invoice } = await createRecords(a);
    checks.push(
      "Current HTTP creates customer, ticket, product, plan, contract and invoice with Chat disabled",
    );
    for (const domain of domains) {
      await stop(domain);
      for (const [other, item] of running) {
        assert.equal(item.child.exitCode, null, other + " restarted unexpectedly");
        assert.equal(
          (await fetch(item.url + "/api/health/live", { signal: AbortSignal.timeout(5000) }))
            .status,
          200,
        );
      }
      await start(domain, "previous");
    }
    assert.equal((await request("directory", "/crm/customers/" + customer.id)).nome, customer.nome);
    await request("directory", "/crm/customers/" + customer.id, "PATCH", { name: "Edited by N-1" });
    assert.equal(
      (await request("directory", "/crm/customers/" + customer.id)).nome,
      "Edited by N-1",
    );
    assert.equal((await request("tickets", "/tickets/" + ticket.id)).title, ticket.title);
    const comment = await request("tickets", "/tickets/" + ticket.id + "/comments", "POST", {
      bodyHtml: "<p>Written by N-1 after return</p>",
    });
    assert.match(comment.id, /^[a-f0-9-]{36}$/);
    assert.equal(
      (await db.ticketComment.findUniqueOrThrow({ where: { id: comment.id } })).bodyHtmlSanitized,
      "<p>Written by N-1 after return</p>",
    );
    const comments = await request("tickets", "/tickets/" + ticket.id + "/comments");
    assert.ok(
      comments.some(
        (x: { id: string; bodyHtmlSanitized: string }) =>
          x.id === comment.id && x.bodyHtmlSanitized === "<p>Written by N-1 after return</p>",
      ),
    );
    assert.ok(
      (await db.ticketHistory.count({
        where: {
          tenantId: a.tenant.id,
          ticketId: ticket.id,
          event: "comment.created",
          toValue: comment.id,
        },
      })) === 1,
    );
    assert.equal(
      (await request("subscriptions", "/subscriptions/plans/" + plan.id)).priceCents,
      12990,
    );
    assert.equal(
      (await request("subscriptions", "/subscriptions/invoices/" + invoice.id)).totalCents,
      12000,
    );
    await request("subscriptions", "/subscriptions/invoices/" + invoice.id + "/status", "POST", {
      expectedRevision: invoice.revision,
      status: "PAID",
      reason: "Paid by N-1 after return",
    });
    const paid = await request("subscriptions", "/subscriptions/invoices/" + invoice.id);
    assert.equal(paid.status, "PAID");
    assert.equal(paid.totalCents, 12000);
    assert.equal(paid.paidCents, 12000);
    checks.push("Preserved L08 HTTP reads and operates records created by current L09/L10 source");
    await request("directory", "/crm/customers/" + customer.id, "GET", undefined, b.token, 404);
    await request("tickets", "/tickets/" + ticket.id, "GET", undefined, b.token, 404);
    await request(
      "subscriptions",
      "/subscriptions/invoices/" + invoice.id,
      "GET",
      undefined,
      b.token,
      404,
    );
    await request(
      "directory",
      "/crm/customers/" + customer.id,
      "PATCH",
      { name: "Foreign mutation" },
      b.token,
      404,
    );
    await request(
      "tickets",
      "/tickets/" + ticket.id + "/comments",
      "POST",
      { bodyHtml: "<p>Foreign mutation</p>" },
      b.token,
      404,
    );
    await request(
      "subscriptions",
      "/subscriptions/invoices/" + invoice.id + "/status",
      "POST",
      { expectedRevision: paid.revision, status: "VOID", reason: "Foreign mutation" },
      b.token,
      404,
    );
    assert.deepEqual(await foreignSnapshot(), foreignBefore);
    assert.equal(
      (await db.customer.findUniqueOrThrow({ where: { id: customer.id } })).name,
      "Edited by N-1",
    );
    assert.equal(await db.ticketComment.count({ where: { ticketId: ticket.id } }), 1);
    assert.equal(
      (await db.commercialInvoice.findUniqueOrThrow({ where: { id: invoice.id } })).status,
      "PAID",
    );
    assert.equal(await db.ticket.count({ where: { tenantId: a.tenant.id } }), 1);
    assert.equal(await db.commercialInvoice.count({ where: { ownerTenantId: a.tenant.id } }), 1);
    checks.push(
      "Cross-tenant reads rejected by previous HTTP; no duplicate ticket/invoice and unrelated tenant preserved",
    );
    report = {
      result: "HTTP_PREVIOUS_VERSION_NEW_WRITES_PASSED",
      artifacts,
      checks,
      limits: [
        "Three API factories, not strict image launchers or ownership transfer",
        "Fixture uses disposable administrative DB credential, not production grants",
        "No attachment/media, identity/control, Chat, queues or external delivery rollback proof",
        "No real deployment or interruption guarantee",
      ],
    };
  } finally {
    await cleanup();
  }
  console.log(JSON.stringify(report));
}

void (process.argv.includes("--child") ? child() : main()).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
