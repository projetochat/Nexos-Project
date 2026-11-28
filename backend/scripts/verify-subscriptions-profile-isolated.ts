import "reflect-metadata";
import { fork, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";
import { randomUUID, generateKeyPairSync } from "node:crypto";
import { PrismaClient, Prisma } from "../src/generated/prisma";
import { SubscriptionsService } from "../src/subscriptions/subscriptions.service";
import { prepareSubscriptionsProfileProof } from "./verify-subscriptions-profile-helper-isolated";
import { startServiceApplication } from "../src/service-composition/http-application";
import { SubscriptionsModule } from "../src/subscriptions/subscriptions.module";
import { JwtService } from "@nestjs/jwt";
import { seedTenantRoles } from "../src/platform/tenant-role-seed";
import type { AuthenticatedUser } from "../src/auth/auth.types";

async function main() {
  const url = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/trixus_test_architecture");
  assert.equal(process.env.TRIXUS_COMMERCIAL_SUBSCRIPTIONS_ENABLED, "true");
  const db = new PrismaClient();
  const checks: string[] = [];
  const profile = await prepareSubscriptionsProfileProof(db);
  try {
    const suffix = randomUUID();
    const a = await db.tenant.create({
      data: { name: "Commercial A", slug: "commercial-a-" + suffix },
    });
    const b = await db.tenant.create({
      data: { name: "Commercial B", slug: "commercial-b-" + suffix },
    });
    const customer = await db.customer.create({
      data: { tenantId: a.id, name: "Synthetic customer" },
    });
    const foreignCustomer = await db.customer.create({
      data: { tenantId: b.id, name: "Foreign customer" },
    });
    const current = {
      userId: randomUUID(),
      tenantId: a.id,
      membershipId: randomUUID(),
      surface: "tenant",
      roleKey: "tenant_admin",
      platformRole: "USER",
    } as AuthenticatedUser;
    const foreign = { ...current, tenantId: b.id };
    const service = new SubscriptionsService(profile.runtime as never);
    const productInput = {
      code: "SAME",
      name: "Support",
      description: "Synthetic service",
      items: [{ name: "Seats", kind: "USERS" }],
    };
    const product = await service.saveProduct(null, productInput, current);
    await service.saveProduct(null, productInput, foreign);
    assert.equal((await service.list("products", current)).total, 1);
    await assert.rejects(service.detail("products", product.id, foreign));
    await assert.rejects(
      service.saveProduct(product.id, { ...productInput, expectedRevision: 1 }, foreign),
    );
    checks.push("same code in different tenants; foreign read/write denied");
    const input = {
      code: "PLAN",
      name: "Support plan",
      status: "ACTIVE",
      currency: "BRL",
      priceCents: 10000,
      reason: "Disposable initial plan",
      composition: [
        {
          productId: product.id,
          items: [{ itemId: product.items[0].id, quantity: 2, unitPriceCents: 5000 }],
        },
      ],
    };
    const plan = await service.savePlan(null, input, current);
    await assert.rejects(service.savePlan(null, { ...input, code: "FOREIGN" }, foreign));
    const contractInput = {
      code: "CONTRACT",
      customerId: customer.id,
      planId: plan.id,
      expectedPlanRevision: 1,
      startsAt: "2026-10-30",
      discountCents: 500,
      reason: "Disposable initial contract",
    };
    await assert.rejects(
      service.saveContract(null, { ...contractInput, customerId: foreignCustomer.id }, current),
    );
    const contract = await service.saveContract(null, contractInput, current);
    const concurrent = await Promise.allSettled(
      ["Plan A", "Plan B"].map((name) =>
        service.savePlan(plan.id, { ...input, name, expectedRevision: 1 }, current),
      ),
    );
    assert.equal(concurrent.filter((result) => result.status === "fulfilled").length, 1);
    const contractAfter = await service.detail("contracts", contract.id, current);
    assert.deepEqual(contractAfter.commercialSnapshot, contract.commercialSnapshot);
    assert.deepEqual(contractAfter.compositionSnapshot, contract.compositionSnapshot);
    checks.push("optimistic concurrent update; immutable contract snapshot after plan edit");
    const invoiceInput = {
      contractId: contract.id,
      dueAt: "2026-11-10",
      referenceAt: "2026-10-01",
      idempotencyKey: "same-invoice-key",
      reason: "Disposable invoice proof",
    };
    const duplicate = await Promise.all([
      service.createInvoice(invoiceInput, current),
      service.createInvoice(invoiceInput, current),
    ]);
    assert.equal(duplicate[0].id, duplicate[1].id);
    assert.equal(duplicate[0].totalCents, 9500);
    await assert.rejects(service.createInvoice({ ...invoiceInput, dueAt: "2026-11-11" }, current));
    const invoices = await Promise.all(
      [1, 2, 3].map((n) =>
        service.createInvoice({ ...invoiceInput, idempotencyKey: "different-key-" + n }, current),
      ),
    );
    assert.equal(new Set(invoices.map((row) => row.number)).size, 3);
    await assert.rejects(
      service.invoiceStatus(duplicate[0].id, 1, "PAID", "Foreign settlement", foreign),
    );
    const paid = await service.invoiceStatus(
      duplicate[0].id,
      1,
      "PAID",
      "Manual synthetic settlement",
      current,
    );
    assert.equal(paid.paidCents, 9500);
    await assert.rejects(
      service.invoiceStatus(paid.id, 2, "VOID", "Double settlement denied", current),
    );
    checks.push("invoice idempotency, unique concurrent numbering, scoped manual settlement");
    const nextCustomer = await db.customer.create({
      data: { tenantId: a.id, name: "Second synthetic customer" },
    });
    const edited = await service.saveContract(
      contract.id,
      {
        ...contractInput,
        customerId: nextCustomer.id,
        expectedPlanRevision: 2,
        discountCents: undefined,
        expectedRevision: 1,
        confirmChange: true,
        reason: "Preserve negotiated amounts when omitted",
      },
      current,
    );
    assert.equal(edited.amountCents, 10000);
    assert.equal(edited.discountCents, 500);
    const issued = await service.detail("invoices", paid.id, current);
    assert.equal(issued.contractRevision, 1);
    assert.equal(
      (issued.commercialSnapshot as { customer: { id: string } }).customer.id,
      customer.id,
    );
    await assert.rejects(
      db.$executeRaw(
        Prisma.sql`UPDATE commercial_invoices SET "contractRevision"=2 WHERE id=${paid.id}`,
      ),
    );
    checks.push(
      "invoice retains originating contract revision and customer; omitted negotiated amounts are preserved",
    );
    const before = await db.commercialProduct.count({ where: { ownerTenantId: a.id } });
    await assert.rejects(
      service.savePlan(null, { ...input, code: "ROLLBACK", reason: "" }, current),
    );
    assert.equal(
      await db.commercialPlan.count({ where: { ownerTenantId: a.id, code: "ROLLBACK" } }),
      0,
    );
    assert.equal(await db.commercialProduct.count({ where: { ownerTenantId: a.id } }), before);
    checks.push("audit validation failure rolls data and plan version back");
    await db.$executeRawUnsafe(
      `CREATE OR REPLACE FUNCTION proof_commercial_storage_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.reason = 'FORCED_STORAGE_FAILURE' THEN RAISE EXCEPTION 'synthetic storage fault'; END IF; RETURN NEW; END; $$`,
    );
    await db.$executeRawUnsafe(
      `CREATE TRIGGER proof_commercial_audit_failure BEFORE INSERT ON commercial_audit_logs FOR EACH ROW EXECUTE FUNCTION proof_commercial_storage_failure()`,
    );
    await db.$executeRawUnsafe(
      `CREATE TRIGGER proof_commercial_history_failure BEFORE INSERT ON commercial_invoice_history FOR EACH ROW EXECUTE FUNCTION proof_commercial_storage_failure()`,
    );
    try {
      await assert.rejects(
        service.savePlan(
          null,
          { ...input, code: "STORAGE-ROLLBACK", reason: "FORCED_STORAGE_FAILURE" },
          current,
        ),
      );
      assert.equal(
        await db.commercialPlan.count({ where: { ownerTenantId: a.id, code: "STORAGE-ROLLBACK" } }),
        0,
      );
      await assert.rejects(
        service.invoiceStatus(invoices[0].id, 1, "PAID", "FORCED_STORAGE_FAILURE", current),
      );
      const unchanged = await service.detail("invoices", invoices[0].id, current);
      assert.equal(unchanged.status, "OPEN");
      assert.equal(unchanged.revision, 1);
      assert.equal(unchanged.paidCents, 0);
      checks.push(
        "actual PostgreSQL audit/history storage faults roll plan version and settlement back atomically",
      );
    } finally {
      await db.$executeRawUnsafe(
        `DROP TRIGGER proof_commercial_audit_failure ON commercial_audit_logs`,
      );
      await db.$executeRawUnsafe(
        `DROP TRIGGER proof_commercial_history_failure ON commercial_invoice_history`,
      );
      await db.$executeRawUnsafe(`DROP FUNCTION proof_commercial_storage_failure()`);
    }
    await assert.rejects(
      db.$executeRaw(
        Prisma.sql`UPDATE commercial_plan_versions SET number=number+100 WHERE "ownerTenantId"=${a.id}`,
      ),
    );
    await assert.rejects(
      db.$executeRaw(
        Prisma.sql`DELETE FROM commercial_contract_history WHERE "ownerTenantId"=${a.id}`,
      ),
    );
    await assert.rejects(
      db.$executeRaw(
        Prisma.sql`UPDATE commercial_products SET "ownerTenantId"=${b.id} WHERE id=${product.id}`,
      ),
    );
    checks.push("database rejects history edits/deletion and ownership mutation");
    const tenantsBefore = await db.tenant.count();
    const legacyBefore = await db.tenantSubscription.count();
    const controlBefore = await db.platformSetting.count();
    await service.cancelContract(contract.id, 2, "Synthetic cancellation", current);
    assert.equal(await db.tenant.count(), tenantsBefore);
    assert.equal(await db.tenantSubscription.count(), legacyBefore);
    assert.equal(await db.platformSetting.count(), controlBefore);
    assert.equal((await service.list("invoices", current)).total, 4);
    await assert.rejects(
      service.createInvoice({ ...invoiceInput, idempotencyKey: "cancelled-contract" }, current),
    );
    await assert.rejects(
      service.list("products", {
        ...current,
        roleKey: "customer_portal",
        portalAccessId: randomUUID(),
      }),
    );
    await assert.rejects(service.list("products", { ...current, surface: "platform" }));
    checks.push(
      "cancellation retains invoices and cannot affect tenant licensing; portal/platform denied",
    );
    const http = await verifyHttp(db, profile.databaseUrl);
    const boundaries = await profile.verify();
    console.log(
      JSON.stringify({
        result: "SUBSCRIPTIONS_DATABASE_PROFILE_PROOF_PASSED",
        checks,
        http,
        boundaries,
        productionChanged: false,
        sqlTenantIsolationClaimed: false,
      }),
    );
  } finally {
    await profile.close();
    await db.$disconnect();
  }
}
async function consumerProcess() {
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  const target = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(target.hostname, "127.0.0.1");
  assert.equal(target.pathname, "/trixus_test_architecture");
  assert.match(target.username, /^trixus_subscriptions_[a-f0-9]+$/);
  for (const key of ["JWT_SECRET", "JWT_REFRESH_SECRET", "TRIXUS_JWT_PRIVATE_KEY"])
    assert.equal(process.env[key], undefined);
  const app = await startServiceApplication(SubscriptionsModule, 0, "verifier");
  process.send?.({ url: await app.getUrl() });
  process.on("message", (message) => {
    if (message === "close") void app.close().then(() => process.disconnect());
  });
}

async function verifyHttp(admin: PrismaClient, databaseUrl: string) {
  const suffix = randomUUID();
  const tenant = await admin.tenant.create({
    data: { name: "Restricted HTTP", slug: "restricted-" + suffix },
  });
  const user = await admin.user.create({
    data: {
      email: suffix + "@architecture.invalid",
      name: "Synthetic",
      passwordHash: "not-a-login-credential",
    },
  });
  const roles = await seedTenantRoles(admin as never, tenant.id);
  const member = await admin.tenantMembership.create({
    data: { tenantId: tenant.id, userId: user.id, roleId: roles.tenant_admin.id },
  });
  const session = await admin.authSession.create({
    data: {
      userId: user.id,
      tenantId: tenant.id,
      membershipId: member.id,
      expiresAt: new Date(Date.now() + 600_000),
    },
  });
  await admin.tenantOnboarding.create({ data: { tenantId: tenant.id, status: "PENDING" } });
  const plan = await admin.plan.create({
    data: { code: suffix, name: "Synthetic licensing", features: {}, limits: {} },
  });
  const licensing = await admin.tenantSubscription.create({
    data: {
      tenantId: tenant.id,
      planId: plan.id,
      status: "ACTIVE",
      currentPeriodEnd: new Date(Date.now() + 600_000),
      featuresSnapshot: { subscriptions: true, chat: false },
      limitsSnapshot: {},
      compositionSnapshot: Prisma.JsonNull,
    },
  });
  const customer = await admin.customer.create({
    data: { tenantId: tenant.id, name: "HTTP customer" },
  });
  const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwt = new JwtService();
  const claims = {
    sub: user.id,
    tenantId: tenant.id,
    membershipId: member.id,
    roleId: roles.tenant_admin.id,
    roleKey: "tenant_admin",
    platformRole: "USER",
    surface: "tenant",
    aud: "trixus-tenant",
    typ: "access",
    sid: session.id,
    iatMs: Date.now(),
  };
  const token = await jwt.signAsync(claims, {
    privateKey: keys.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    algorithm: "RS256",
    issuer: "trixus-identity",
    expiresIn: "10m",
  });
  const env = {
    ...process.env,
    DATABASE_URL: databaseUrl,
    TRIXUS_JWT_ASYMMETRIC_ENABLED: "true",
    TRIXUS_AUTH_TOKEN_ROLE: "verifier",
    TRIXUS_JWT_PUBLIC_KEY: keys.publicKey.export({ type: "spki", format: "pem" }).toString(),
  };
  // Do not pass administrative database aliases or any signing material to the consumer.
  for (const key of [
    "JWT_SECRET",
    "JWT_REFRESH_SECRET",
    "TRIXUS_JWT_PRIVATE_KEY",
    "TRIXUS_TEST_DATABASE_URL",
  ])
    delete env[key as keyof typeof env];
  let child: ChildProcess | undefined;
  const routes = new Set<string>();
  try {
    child = fork(__filename, ["--consumer"], {
      env,
      stdio: ["ignore", "ignore", "inherit", "ipc"],
    });
    const endpoint = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error("Restricted consumer startup timeout")),
        30_000,
      );
      child!.once("message", (value) => {
        clearTimeout(timer);
        resolve((value as { url: string }).url);
      });
      child!.once("exit", (code) => {
        clearTimeout(timer);
        reject(new Error("Restricted consumer exited: " + code));
      });
      child!.once("error", reject);
    });
    async function request(
      method: string,
      path: string,
      body?: unknown,
      expected = method === "POST" ? 201 : 200,
      accessToken = token,
    ) {
      const response = await fetch(endpoint + "/api" + path, {
        method,
        headers: { authorization: "Bearer " + accessToken, "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const result = (await response.json()) as Record<string, unknown>;
      assert.equal(response.status, expected, method + " " + path + " " + JSON.stringify(result));
      if (expected < 300)
        routes.add(method + " " + path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ":id"));
      return result;
    }
    await request("GET", "/subscriptions/products", undefined, 401, "invalid");
    await request("GET", "/auth/profile", undefined, 404);
    await request(
      "POST",
      "/auth/login",
      { email: "synthetic@architecture.invalid", password: "not-a-credential" },
      404,
    );
    const productInput = {
      code: "HTTP",
      name: "HTTP product",
      description: "Synthetic",
      items: [{ name: "Seats", kind: "USERS" }],
    };
    const product = await request("POST", "/subscriptions/products", productInput);
    await request("GET", "/subscriptions/products");
    await request("GET", "/subscriptions/products/" + product.id);
    const updatedProduct = await request("PUT", "/subscriptions/products/" + product.id, {
      ...productInput,
      name: "Edited",
      expectedRevision: 1,
    });
    const planInput = {
      code: "HTTP-PLAN",
      name: "HTTP plan",
      status: "ACTIVE",
      currency: "BRL",
      priceCents: 1000,
      composition: [
        {
          productId: product.id,
          items: [
            {
              itemId: (updatedProduct.items as Array<{ id: string }>)[0].id,
              quantity: 1,
              unitPriceCents: 1000,
            },
          ],
        },
      ],
      reason: "Synthetic proof",
    };
    const commercialPlan = await request("POST", "/subscriptions/plans", planInput);
    await request("GET", "/subscriptions/plans");
    await request("GET", "/subscriptions/plans/" + commercialPlan.id);
    await request("PUT", "/subscriptions/plans/" + commercialPlan.id, {
      ...planInput,
      expectedRevision: 1,
    });
    const contractInput = {
      code: "HTTP-CONTRACT",
      customerId: customer.id,
      planId: commercialPlan.id,
      expectedPlanRevision: 2,
      startsAt: "2026-11-03",
      reason: "Synthetic contract",
    };
    const contract = await request("POST", "/subscriptions/contracts", contractInput);
    await request("GET", "/subscriptions/contracts");
    await request("GET", "/subscriptions/contracts/" + contract.id);
    await request("PUT", "/subscriptions/contracts/" + contract.id, {
      ...contractInput,
      expectedRevision: 1,
      confirmChange: true,
    });
    const invoiceInput = {
      contractId: contract.id,
      dueAt: "2026-11-20",
      referenceAt: "2026-11-01",
      idempotencyKey: "http-invoice-proof",
      reason: "Synthetic invoice",
    };
    const invoice = await request("POST", "/subscriptions/invoices", invoiceInput);
    const repeated = await request("POST", "/subscriptions/invoices", invoiceInput);
    assert.equal(repeated.id, invoice.id);
    await request("GET", "/subscriptions/invoices");
    await request("GET", "/subscriptions/invoices/" + invoice.id);
    await request("POST", "/subscriptions/invoices/" + invoice.id + "/status", {
      expectedRevision: 1,
      status: "PAID",
      reason: "Manual settlement",
    });
    const voidInvoice = await request("POST", "/subscriptions/invoices", {
      ...invoiceInput,
      idempotencyKey: "http-void-proof",
    });
    await request("POST", "/subscriptions/invoices/" + voidInvoice.id + "/status", {
      expectedRevision: 1,
      status: "VOID",
      reason: "Manual void",
    });
    await request("POST", "/subscriptions/contracts/" + contract.id + "/cancel", {
      expectedRevision: 2,
      confirm: true,
      reason: "Synthetic cancellation",
    });
    await request("POST", "/subscriptions/plans/" + commercialPlan.id + "/archive", {
      expectedRevision: 2,
    });
    await request("POST", "/subscriptions/products/" + product.id + "/archive", {
      expectedRevision: 2,
    });
    assert.equal(routes.size, 19);
    // A common role receives only its own grants, even when the token claims administrator.
    const limited = await admin.role.create({
      data: {
        tenantId: tenant.id,
        key: "commercial_reader",
        name: "Reader",
        permissions: { create: { permissionId: "subscriptions.products.read" } },
      },
    });
    await admin.tenantMembership.update({ where: { id: member.id }, data: { roleId: limited.id } });
    await request("GET", "/subscriptions/products");
    await request("POST", "/subscriptions/products", { ...productInput, code: "DENIED" }, 403);
    await request("GET", "/subscriptions/contracts", undefined, 403);
    await admin.tenantSubscription.update({
      where: { id: licensing.id },
      data: { featuresSnapshot: { subscriptions: false, chat: false } },
    });
    await request("GET", "/subscriptions/products", undefined, 403);
    await admin.tenantSubscription.update({
      where: { id: licensing.id },
      data: { featuresSnapshot: { subscriptions: true, chat: false } },
    });
    await admin.authSession.update({ where: { id: session.id }, data: { revokedAt: new Date() } });
    await request("GET", "/subscriptions/products", undefined, 401);
    return {
      successfulRouteShapes: routes.size,
      publicKeyOnlyConsumer: true,
      restrictedDatabaseCredential: true,
      pendingChatOnboardingDoesNotBlock: true,
      granularRoleAndFeatureAndRevocationChecked: true,
      loginRouteNotExposed: true,
    };
  } finally {
    if (child && child.exitCode === null && child.connected) {
      const exit = once(child, "exit");
      child.send("close");
      const timer = setTimeout(() => child?.kill("SIGKILL"), 10_000);
      await exit;
      clearTimeout(timer);
    } else if (child && child.exitCode === null) child.kill("SIGKILL");
  }
}

(process.argv[2] === "--consumer" ? consumerProcess() : main()).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
