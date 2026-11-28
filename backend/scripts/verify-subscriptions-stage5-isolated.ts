import "reflect-metadata";
import assert from "node:assert/strict";
import { fork, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import { randomUUID, generateKeyPairSync } from "node:crypto";
import { JwtService } from "@nestjs/jwt";
import { ModulesContainer } from "@nestjs/core";
import { PrismaClient } from "../src/generated/prisma";
import type { TenantMembership } from "../src/generated/prisma";
import type { AuthenticatedUser } from "../src/auth/auth.types";
import { seedTenantRoles } from "../src/platform/tenant-role-seed";
import { SubscriptionsService } from "../src/subscriptions/subscriptions.service";
import { prepareSubscriptionsProfileProof } from "./verify-subscriptions-profile-helper-isolated";
const artifact = createRequire(__filename);
function guard() {
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/trixus_test_architecture");
}
async function consumer() {
  guard();
  for (const key of ["JWT_SECRET", "JWT_REFRESH_SECRET", "TRIXUS_JWT_PRIVATE_KEY"])
    assert.equal(process.env[key], undefined);
  const { SubscriptionsModule } = artifact(
    "../dist-services/subscriptions/subscriptions/subscriptions.module.js",
  );
  const { startServiceApplication } = artifact(
    "../dist-services/subscriptions/service-composition/http-application.js",
  );
  let intervals = 0;
  const original = global.setInterval;
  global.setInterval = ((...args: Parameters<typeof setInterval>) => {
    intervals++;
    return original(...args);
  }) as typeof setInterval;
  const app = await startServiceApplication(SubscriptionsModule, 0, "verifier");
  global.setInterval = original;
  assert.equal(intervals, 0);
  const providers = [...app.get(ModulesContainer).values()].flatMap((m) =>
    [...m.providers.values()].map((p) => p.instance?.constructor?.name),
  );
  assert.ok(
    !providers.some((n: string) => /Gateway|Worker|Poller|Cleanup|MessagingService/.test(n ?? "")),
  );
  process.send?.({ url: await app.getUrl(), intervals });
  process.on("message", (m) => {
    if (m === "close") void app.close().then(() => process.disconnect());
  });
}
type RecordValue = {
  id: string;
  revision: number;
  items: Array<{ id: string; kind: string; name: string }>;
  [key: string]: unknown;
};
async function main() {
  guard();
  const db = new PrismaClient();
  let child: ChildProcess | undefined;
  const profile = await prepareSubscriptionsProfileProof(db);
  try {
    const pair = generateKeyPairSync("rsa", { modulusLength: 2048 }),
      privateKey = pair.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
      publicKey = pair.publicKey.export({ type: "spki", format: "pem" }).toString(),
      jwt = new JwtService();
    async function fixture(label: string) {
      const t = await db.tenant.create({ data: { name: label, slug: "stage5-" + randomUUID() } });
      const roles = await seedTenantRoles(db as never, t.id);
      const u = await db.user.create({
        data: {
          email: randomUUID() + "@architecture.invalid",
          name: "Synthetic actor",
          passwordHash: "not-a-login",
        },
      });
      const member = await db.tenantMembership.create({
        data: { tenantId: t.id, userId: u.id, roleId: roles.tenant_admin.id },
      });
      await db.tenantOnboarding.create({ data: { tenantId: t.id, status: "PENDING" } });
      const license = await db.plan.create({
        data: { code: randomUUID(), name: "Synthetic license", features: {}, limits: {} },
      });
      await db.tenantSubscription.create({
        data: {
          tenantId: t.id,
          planId: license.id,
          status: "ACTIVE",
          currentPeriodEnd: new Date(Date.now() + 3600000),
          featuresSnapshot: { subscriptions: true, chat: false, tickets: true },
          limitsSnapshot: {},
        },
      });
      const customer = await db.customer.create({
        data: { tenantId: t.id, name: "Cliente de demonstração " + label },
      });
      return { t, u, member, roles, customer };
    }
    const a = await fixture("Empresa A"),
      b = await fixture("Empresa B");
    const current = (f: typeof a): AuthenticatedUser => ({
      tenantId: f.t.id,
      userId: f.u.id,
      membershipId: f.member.id,
      roleId: f.member.roleId,
      roleKey: "tenant_admin",
      platformRole: "USER",
      surface: "tenant",
    });
    const service = new SubscriptionsService(profile.runtime as never);
    async function mint(member: TenantMembership, portalAccessId?: string) {
      const session = await db.authSession.create({
        data: {
          tenantId: member.tenantId,
          userId: member.userId,
          membershipId: member.id,
          portalAccessId,
          expiresAt: new Date(Date.now() + 1800000),
        },
      });
      const portalRole = portalAccessId
        ? await db.role.findUniqueOrThrow({
            where: { tenantId_key: { tenantId: member.tenantId, key: "customer_portal" } },
          })
        : null;
      return jwt.signAsync(
        {
          sub: member.userId,
          tenantId: member.tenantId,
          membershipId: member.id,
          roleId: portalRole?.id ?? member.roleId,
          roleKey: portalRole ? "customer_portal" : "tenant_admin",
          platformRole: "USER",
          surface: "tenant",
          aud: "trixus-tenant",
          typ: "access",
          sid: session.id,
          portalAccessId,
          iatMs: Date.now(),
        },
        { privateKey, algorithm: "RS256", issuer: "trixus-identity", expiresIn: "30m" },
      );
    }
    const productInput = {
      code: "SUPORTE",
      name: "Atendimento e suporte técnico",
      description: "Serviço de demonstração com usuários e suporte",
      items: [
        { name: "Usuários", kind: "USERS" },
        { name: "Conexões", kind: "CONNECTIONS" },
      ],
    };
    const product = await service.saveProduct(null, productInput, current(a));
    const foreignProduct = await service.saveProduct(null, productInput, current(b));
    const planInput = {
      code: "PRO",
      name: "Plano Profissional",
      status: "ACTIVE",
      currency: "BRL",
      priceCents: 12990,
      composition: [
        {
          productId: product.id,
          items: [
            { itemId: product.items[0].id, quantity: 5, unitPriceCents: 2000 },
            { itemId: product.items[1].id, quantity: 1, unitPriceCents: 2990 },
          ],
        },
      ],
      reason: "Ensaio L05",
    };
    const plan = await service.savePlan(null, planInput, current(a));
    const contractInput = {
      code: "CT-2026",
      customerId: a.customer.id,
      planId: plan.id,
      expectedPlanRevision: 1,
      startsAt: "2026-11-04",
      amountCents: 12990,
      discountCents: 990,
      reason: "Ensaio L05",
    };
    const contract = await service.saveContract(null, contractInput, current(a));
    const invoiceInput = {
      contractId: contract.id,
      dueAt: "2026-11-20",
      referenceAt: "2026-11-01",
      idempotencyKey: "stage5-invoice",
      reason: "Emissão manual",
    };
    const invoice = await service.createInvoice(invoiceInput, current(a));
    const foreignPlan = await service.savePlan(
      null,
      {
        ...planInput,
        composition: [
          {
            productId: foreignProduct.id,
            items: foreignProduct.items.map((item, index) => ({
              itemId: item.id,
              quantity: index ? 1 : 5,
              unitPriceCents: index ? 2990 : 2000,
            })),
          },
        ],
      },
      current(b),
    );
    const foreignContract = await service.saveContract(
      null,
      { ...contractInput, customerId: b.customer.id, planId: foreignPlan.id },
      current(b),
    );
    const foreignInvoice = await service.createInvoice(
      { ...invoiceInput, contractId: foreignContract.id },
      current(b),
    );
    assert.equal(foreignInvoice.number, invoice.number);

    const env: NodeJS.ProcessEnv = {
      ...process.env,
      DATABASE_URL: profile.databaseUrl,
      TRIXUS_JWT_ASYMMETRIC_ENABLED: "true",
      TRIXUS_JWT_PUBLIC_KEY: publicKey,
      TRIXUS_AUTH_TOKEN_ROLE: "verifier",
    };
    for (const key of [
      "JWT_SECRET",
      "JWT_REFRESH_SECRET",
      "TRIXUS_JWT_PRIVATE_KEY",
      "TRIXUS_TEST_DATABASE_URL",
      "TRIXUS_REFRESH_KEY_RING",
    ])
      delete env[key];
    child = fork(__filename, ["--consumer"], {
      env,
      stdio: ["ignore", "ignore", "inherit", "ipc"],
    });
    const base = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(Error("Subscription startup timeout")), 30000);
      child!.once("message", (m) => {
        clearTimeout(timer);
        resolve((m as { url: string }).url);
      });
      child!.once("exit", (c) => {
        clearTimeout(timer);
        reject(Error("Subscription startup exit " + c));
      });
    });
    const token = await mint(a.member);
    async function request(
      method: string,
      path: string,
      body: unknown,
      status: number,
      access = token,
    ) {
      const response = await fetch(base + "/api/subscriptions" + path, {
        method,
        headers: { authorization: "Bearer " + access, "content-type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const result = (await response.json()) as RecordValue;
      assert.equal(response.status, status, method + " " + path + ": " + JSON.stringify(result));
      return result;
    }
    const matrix: Array<{
      permission: string;
      method: string;
      path: string;
      body?: unknown;
      status: number;
    }> = [];
    for (const [kind, id, permission] of [
      ["products", product.id, "products"],
      ["plans", plan.id, "plans"],
      ["contracts", contract.id, "contracts"],
      ["invoices", invoice.id, "finance"],
    ]) {
      matrix.push(
        {
          permission: `subscriptions.${permission}.read`,
          method: "GET",
          path: "/" + kind,
          status: 200,
        },
        {
          permission: `subscriptions.${permission}.read`,
          method: "GET",
          path: `/${kind}/${id}`,
          status: 200,
        },
      );
    }
    const mutableProduct = await service.saveProduct(
        null,
        { ...productInput, code: "EDIT" },
        current(a),
      ),
      archiveProduct = await service.saveProduct(
        null,
        { ...productInput, code: "ARCHIVE" },
        current(a),
      );
    const mutablePlan = await service.savePlan(null, { ...planInput, code: "EDIT" }, current(a)),
      archivePlan = await service.savePlan(null, { ...planInput, code: "ARCHIVE" }, current(a));
    const mutableContract = await service.saveContract(
        null,
        { ...contractInput, code: "EDIT" },
        current(a),
      ),
      cancelContract = await service.saveContract(
        null,
        { ...contractInput, code: "CANCEL" },
        current(a),
      );
    const settleInvoice = await service.createInvoice(
      { ...invoiceInput, idempotencyKey: "settle" },
      current(a),
    );
    matrix.push(
      {
        permission: "subscriptions.products.create",
        method: "POST",
        path: "/products",
        body: { ...productInput, code: "GRANTED" },
        status: 201,
      },
      {
        permission: "subscriptions.products.update",
        method: "PUT",
        path: "/products/" + mutableProduct.id,
        body: { ...productInput, code: "EDIT", expectedRevision: 1 },
        status: 200,
      },
      {
        permission: "subscriptions.products.archive",
        method: "POST",
        path: `/products/${archiveProduct.id}/archive`,
        body: { expectedRevision: 1 },
        status: 201,
      },
      {
        permission: "subscriptions.plans.create",
        method: "POST",
        path: "/plans",
        body: { ...planInput, code: "GRANTED" },
        status: 201,
      },
      {
        permission: "subscriptions.plans.update",
        method: "PUT",
        path: `/plans/${mutablePlan.id}`,
        body: { ...planInput, code: "EDIT", expectedRevision: 1 },
        status: 200,
      },
      {
        permission: "subscriptions.plans.archive",
        method: "POST",
        path: `/plans/${archivePlan.id}/archive`,
        body: { expectedRevision: 1 },
        status: 201,
      },
      {
        permission: "subscriptions.contracts.create",
        method: "POST",
        path: "/contracts",
        body: { ...contractInput, code: "GRANTED" },
        status: 201,
      },
      {
        permission: "subscriptions.contracts.update",
        method: "PUT",
        path: `/contracts/${mutableContract.id}`,
        body: { ...contractInput, code: "EDIT", expectedRevision: 1, confirmChange: true },
        status: 200,
      },
      {
        permission: "subscriptions.contracts.cancel",
        method: "POST",
        path: `/contracts/${cancelContract.id}/cancel`,
        body: { expectedRevision: 1, confirm: true, reason: "Ensaio cancelamento" },
        status: 201,
      },
      {
        permission: "subscriptions.finance.create",
        method: "POST",
        path: "/invoices",
        body: { ...invoiceInput, idempotencyKey: "GRANTED-INVOICE" },
        status: 201,
      },
      {
        permission: "subscriptions.finance.settle",
        method: "POST",
        path: `/invoices/${settleInvoice.id}/status`,
        body: { expectedRevision: 1, status: "PAID", reason: "Baixa manual" },
        status: 201,
      },
    );
    assert.equal(matrix.length, 19);
    const permissions = [...new Set(matrix.map((m) => m.permission))];
    assert.equal(permissions.length, 15);
    let negative = 0,
      positive = 0;
    for (const permission of permissions) {
      const role = await db.role.create({
        data: {
          tenantId: a.t.id,
          key: "proof-" + randomUUID(),
          name: "Perfil de ensaio",
          permissions: { create: { permissionId: permission } },
        },
      });
      const user = await db.user.create({
        data: {
          email: randomUUID() + "@architecture.invalid",
          name: "Limited",
          passwordHash: "not-a-login",
        },
      });
      const member = await db.tenantMembership.create({
          data: { tenantId: a.t.id, userId: user.id, roleId: role.id },
        }),
        access = await mint(member);
      for (const op of matrix) {
        if (op.permission === permission) {
          await request(op.method, op.path, op.body, op.status, access);
          positive++;
        } else {
          await request(op.method, op.path, op.body, 403, access);
          negative++;
        }
      }
    }
    assert.equal(positive, 19);
    assert.equal(negative, 266);
    await request(
      "POST",
      "/products",
      { ...productInput, code: "OWNER", ownerTenantId: b.t.id },
      400,
    );
    await request(
      "PUT",
      "/contracts/" + contract.id,
      { ...contractInput, expectedRevision: 1, confirmChange: true, ownerTenantId: b.t.id },
      400,
    );
    await request(
      "POST",
      "/contracts",
      { ...contractInput, code: "FOREIGN", customerId: b.customer.id },
      404,
    );
    const foreign = await mint(b.member);
    for (const kind of ["products", "plans", "contracts", "invoices"]) {
      const row = { products: product, plans: plan, contracts: contract, invoices: invoice }[kind]!;
      await request("GET", `/${kind}/${row.id}`, undefined, 404, foreign);
    }
    const foreignWrites = [
      ["PUT", "/products/" + product.id, { ...productInput, expectedRevision: 1 }],
      ["POST", `/products/${product.id}/archive`, { expectedRevision: 1 }],
      ["PUT", "/plans/" + plan.id, { ...planInput, expectedRevision: 1 }],
      ["POST", `/plans/${plan.id}/archive`, { expectedRevision: 1 }],
      [
        "PUT",
        "/contracts/" + contract.id,
        { ...contractInput, expectedRevision: 1, confirmChange: true },
      ],
      [
        "POST",
        `/contracts/${contract.id}/cancel`,
        { expectedRevision: 1, confirm: true, reason: "Foreign request" },
      ],
      [
        "POST",
        `/invoices/${invoice.id}/status`,
        { expectedRevision: 1, status: "PAID", reason: "Foreign request" },
      ],
      ["POST", "/plans", { ...planInput, code: "FOREIGN-REF" }],
      ["POST", "/contracts", { ...contractInput, code: "FOREIGN-REF" }],
      ["POST", "/invoices", { ...invoiceInput, idempotencyKey: "foreign-reference" }],
    ] as const;
    for (const [method, path, body] of foreignWrites)
      await request(method, path, body, 404, foreign);
    const branch = await db.customerBranch.create({
      data: {
        tenantId: a.t.id,
        customerId: a.customer.id,
        name: "Matriz",
        city: "Ensaio",
        state: "SP",
      },
    });
    const contact = await db.contact.create({
      data: {
        tenantId: a.t.id,
        customerId: a.customer.id,
        name: "Contato de ensaio",
        phone: "5511991112222",
        normalizedPhone: "5511991112222",
      },
    });
    const portal = await db.customerPortalAccess.create({
      data: {
        tenantId: a.t.id,
        customerId: a.customer.id,
        contactId: contact.id,
        userId: a.u.id,
        membershipId: a.member.id,
        login: a.u.email,
        accessProfile: "FULL_ACCESS",
        branchId: branch.id,
      },
    });
    await db.role.upsert({
      where: { tenantId_key: { tenantId: a.t.id, key: "customer_portal" } },
      create: { tenantId: a.t.id, key: "customer_portal", name: "Portal do Cliente", system: true },
      update: {},
    });
    const portalToken = await mint(a.member, portal.id);
    const platformUser = await db.user.create({
      data: {
        email: randomUUID() + "@architecture.invalid",
        name: "Central",
        passwordHash: "not-login",
        platformRole: "ADMIN",
      },
    });
    const platformSession = await db.authSession.create({
      data: { userId: platformUser.id, expiresAt: new Date(Date.now() + 600000) },
    });
    const platformToken = await jwt.signAsync(
      {
        sub: platformUser.id,
        tenantId: "",
        membershipId: "",
        roleId: "",
        roleKey: "",
        platformRole: "ADMIN",
        surface: "platform",
        aud: "trixus-platform",
        typ: "access",
        sid: platformSession.id,
      },
      { privateKey, algorithm: "RS256", issuer: "trixus-identity", expiresIn: "10m" },
    );
    for (const access of [portalToken, platformToken])
      for (const op of matrix) await request(op.method, op.path, op.body, 403, access);
    // Renaming or archiving the customer never rewrites historical commercial snapshots.
    const snapshot = (await service.detail("contracts", contract.id, current(a)))
      .commercialSnapshot;
    await db.customer.update({
      where: { id: a.customer.id },
      data: { name: "Cliente alterado após contrato", archivedAt: new Date() },
    });
    assert.deepEqual(
      (await service.detail("contracts", contract.id, current(a))).commercialSnapshot,
      snapshot,
    );
    await request("POST", "/contracts", { ...contractInput, code: "ARCHIVED-CUSTOMER" }, 404);
    await request(
      "PUT",
      "/contracts/" + contract.id,
      { ...contractInput, expectedRevision: 1, confirmChange: true },
      404,
    );
    const afterArchiveInvoice = await request(
      "POST",
      "/invoices",
      { ...invoiceInput, idempotencyKey: "after-customer-archive" },
      201,
    );
    assert.equal(afterArchiveInvoice.totalCents, 12000);
    await db.customer.update({ where: { id: a.customer.id }, data: { archivedAt: null } });
    const repeated = await Promise.allSettled(
      [1, 2].map(() =>
        service.saveContract(null, { ...contractInput, code: "REPEATED" }, current(a)),
      ),
    );
    assert.equal(repeated.filter((x) => x.status === "fulfilled").length, 1);
    assert.equal(
      await db.commercialContract.count({ where: { ownerTenantId: a.t.id, code: "REPEATED" } }),
      1,
    );
    const repeatedRow = await db.commercialContract.findFirstOrThrow({
      where: { ownerTenantId: a.t.id, code: "REPEATED" },
    });
    const failedCreation = repeated.find((result) => result.status === "rejected");
    assert.ok(failedCreation && failedCreation.status === "rejected");
    assert.equal(failedCreation.reason.getStatus(), 409);
    assert.equal(failedCreation.reason.getResponse().code, "DUPLICATE_RECORD");
    const [repeatCounts] = await db.$queryRaw<
      Array<{ history: number; audit: number }>
    >`SELECT (SELECT count(*)::int FROM commercial_contract_history WHERE "contractId"=${repeatedRow.id}) AS history,(SELECT count(*)::int FROM commercial_audit_logs WHERE "entityId"=${repeatedRow.id} AND action='contract.created') AS audit`;
    assert.deepEqual(repeatCounts, { history: 1, audit: 1 });
    const [beforeHistory] = await db.$queryRaw<
      Array<{ n: number }>
    >`SELECT count(*)::int AS n FROM commercial_invoice_history WHERE "invoiceId"=${invoice.id}`;
    const settled = await Promise.allSettled(
      [1, 2].map(() =>
        service.invoiceStatus(invoice.id, 1, "PAID", "Baixa concorrente", current(a)),
      ),
    );
    assert.equal(settled.filter((x) => x.status === "fulfilled").length, 1);
    const [afterHistory] = await db.$queryRaw<
      Array<{ n: number }>
    >`SELECT count(*)::int AS n FROM commercial_invoice_history WHERE "invoiceId"=${invoice.id}`;
    assert.equal(afterHistory.n, beforeHistory.n + 1);
    const failedSettlement = settled.find((result) => result.status === "rejected");
    assert.ok(failedSettlement && failedSettlement.status === "rejected");
    assert.equal(failedSettlement.reason.getStatus(), 409);
    assert.equal(failedSettlement.reason.getResponse().code, "COMMERCIAL_REVISION_CONFLICT");
    const [paidAudit] = await db.$queryRaw<
      Array<{ n: number }>
    >`SELECT count(*)::int AS n FROM commercial_audit_logs WHERE "entityId"=${invoice.id} AND action='invoice.paid'`;
    assert.equal(paidAudit.n, 1);

    const beforeTenant = await db.tenant.findUniqueOrThrow({ where: { id: a.t.id } }),
      beforeLicense = await db.tenantSubscription.findFirstOrThrow({
        where: { tenantId: a.t.id },
      });
    await request(
      "POST",
      `/contracts/${contract.id}/cancel`,
      { expectedRevision: 1, confirm: true, reason: "Cancelamento comercial" },
      201,
    );
    await request(
      "POST",
      `/contracts/${contract.id}/cancel`,
      { expectedRevision: 1, confirm: true, reason: "Repetição recusada" },
      409,
    );
    assert.deepEqual(await db.tenant.findUniqueOrThrow({ where: { id: a.t.id } }), beforeTenant);
    assert.deepEqual(
      await db.tenantSubscription.findFirstOrThrow({ where: { tenantId: a.t.id } }),
      beforeLicense,
    );
    assert.equal(
      (await service.detail("invoices", afterArchiveInvoice.id, current(a))).status,
      "OPEN",
    );
    await assert.rejects(service.list("products", { ...current(a), surface: "platform" }));
    await assert.rejects(
      service.list("products", {
        ...current(a),
        roleKey: "customer_portal",
        portalAccessId: randomUUID(),
      }),
    );
    const visual: Record<string, unknown> = {
      lists: {},
      details: {},
      customers: [a.customer],
      permissions: permissions,
      features: { subscriptions: true, chat: false, tickets: true },
    };
    for (const kind of ["products", "plans", "contracts", "invoices"] as const) {
      const list = await service.list(kind, current(a));
      (visual.lists as Record<string, unknown>)[kind] = list;
      for (const row of list.items)
        (visual.details as Record<string, unknown>)[row.id] = await service.detail(
          kind,
          row.id,
          current(a),
        );
    }
    writeFileSync("/tmp/subscriptions-stage5-visual.json", JSON.stringify(visual));
    const sql = await profile.verify();
    console.log(
      JSON.stringify({
        result: "SUBSCRIPTIONS_STAGE5_ISOLATED_PASSED",
        compiledPassiveConsumer: true,
        publicKeyOnlyConsumer: true,
        sqlProfile: sql,
        permissionRows: 15,
        allowedRouteCases: positive,
        deniedRouteCases: negative,
        ownerInjectionRejected: true,
        foreignCustomerAndRecordsRejected: true,
        foreignMutationCases: 10,
        forbiddenContextHttpCases: 38,
        sameCodesAndInvoiceNumbersAcrossOwners: true,
        customerRenameAndArchiveSnapshotPreserved: true,
        archivedCustomerInvoicePolicyPreserved: true,
        repeatedContractCreatedOnce: true,
        concurrentSettlementHistoryOnce: true,
        cancellationPreservesTenantAndLicensing: true,
        chatDisabledAndPendingOnboarding: true,
        visualDataFromRealApiCore: true,
        currentEnvironmentsChanged: false,
      }),
    );
  } finally {
    if (child && child.exitCode === null) {
      const done = once(child, "exit");
      child.send("close");
      await done;
    }
    await profile.runtime.$disconnect();
    await db.$disconnect();
  }
}
(process.argv.includes("--consumer") ? consumer() : main()).catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
