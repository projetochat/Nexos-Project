import "reflect-metadata";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "../src/generated/prisma";
import { SubscriptionsService } from "../src/subscriptions/subscriptions.service";
import type { AuthenticatedUser } from "../src/auth/auth.types";

async function main() {
  const url = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.TRIXUS_ARCHITECTURE_DISPOSABLE, "true");
  assert.equal(process.env.TRIXUS_COMMERCIAL_SUBSCRIPTIONS_ENABLED, "true");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/trixus_test_architecture");
  const token = process.env.TRIXUS_ARCHITECTURE_RESOURCE_TOKEN;
  assert.match(token ?? "", /^[0-9a-f]{48}$/);
  const db = new PrismaClient();
  const started = Date.now();
  const checks: string[] = [];
  try {
    const [target] = await db.$queryRaw<
      Array<{ database: string; marker: string; server: string }>
    >`
      SELECT current_database() AS database,
      current_setting('trixus.architecture_disposable', true) AS marker,
      host(inet_server_addr()) AS server`;
    assert.equal(target.database, "trixus_test_architecture");
    assert.equal(target.marker, token);
    assert.equal(target.server, "127.0.0.1");
    const tenants = await Promise.all(
      ["A", "B"].map((name) =>
        db.tenant.create({
          data: { name: `Filter fixture ${name}`, slug: `filter-${randomUUID()}` },
        }),
      ),
    );
    const [own, foreign] = tenants.map(
      (tenant) =>
        ({
          userId: randomUUID(),
          tenantId: tenant.id,
          membershipId: randomUUID(),
          surface: "tenant",
          roleKey: "tenant_admin",
          platformRole: "USER",
        }) as AuthenticatedUser,
    );
    const service = new SubscriptionsService(db as never);
    const product = (code: string, name: string, status = "ACTIVE") => ({
      code,
      name,
      description: "Disposable fixture",
      status,
      items: [{ name: "Seats", kind: "USERS" }],
    });
    const first = await service.saveProduct(null, product("P-1", "Needle alpha"), own);
    await service.saveProduct(null, product("P-2", "nEeDlE beta"), own);
    await service.saveProduct(null, product("P-3", "Needle suspended", "SUSPENDED"), own);
    const archived = await service.saveProduct(null, product("P-4", "Needle archived"), own);
    await service.archive("products", archived.id, archived.revision, own);
    const literal = "%' OR TRUE --";
    const literalProduct = await service.saveProduct(null, product("P-5", literal), own);
    const foreignProduct = await service.saveProduct(
      null,
      product("P-1", "Needle foreign"),
      foreign,
    );
    const page1 = await service.list("products", own, 1, 1, { q: "NEEDLE", status: "ACTIVE" });
    const page2 = await service.list("products", own, 2, 1, { q: "NEEDLE", status: "ACTIVE" });
    assert.equal(page1.total, 2);
    assert.equal(page2.total, 2);
    assert.equal(page1.items.length, 1);
    assert.equal(page2.items.length, 1);
    assert.notEqual(page1.items[0].id, page2.items[0].id);
    assert.ok([...page1.items, ...page2.items].every((row) => row.ownerTenantId === own.tenantId));
    assert.equal(
      (await service.list("products", own, 3, 1, { q: "NEEDLE", status: "ACTIVE" })).items.length,
      0,
    );
    assert.equal(
      (await service.list("products", own, 1, 25, { q: literal })).items[0].id,
      literalProduct.id,
    );
    assert.equal((await service.list("products", own, 1, 25, { q: literal })).total, 1);
    assert.equal((await service.list("products", own, 1, 25, { status: "SUSPENDED" })).total, 1);
    await assert.rejects(service.detail("products", first.id, foreign));
    checks.push(
      "product count/pagination/status, case-insensitive literal search, archived and foreign isolation",
    );

    const plan = (code: string, name: string, id: string, itemId: string, status = "ACTIVE") => ({
      code,
      name,
      status,
      currency: "BRL",
      priceCents: 1000,
      reason: "Disposable plan",
      composition: [{ productId: id, items: [{ itemId, quantity: 1, unitPriceCents: 1000 }] }],
    });
    const ownPlan = await service.savePlan(
      null,
      plan("PLAN-1", "Needle plan", first.id, first.items[0].id),
      own,
    );
    await service.savePlan(
      null,
      plan("PLAN-2", "Needle inactive", first.id, first.items[0].id, "INACTIVE"),
      own,
    );
    const foreignPlan = await service.savePlan(
      null,
      plan("PLAN-1", "Needle foreign", foreignProduct.id, foreignProduct.items[0].id),
      foreign,
    );
    const plans = await service.list("plans", own, 1, 25, { q: "needle", status: "ACTIVE" });
    assert.equal(plans.total, 1);
    assert.equal(plans.items[0].id, ownPlan.id);
    checks.push("plan filters preserve owner and active status");

    const customers = await Promise.all(
      tenants.map((tenant) =>
        db.customer.create({ data: { tenantId: tenant.id, name: "Disposable customer" } }),
      ),
    );
    const contract = (code: string, customerId: string, planId: string) => ({
      code,
      customerId,
      planId,
      expectedPlanRevision: 1,
      startsAt: "2026-11-03",
      reason: "Disposable contract",
    });
    const ownContract = await service.saveContract(
      null,
      contract("NEEDLE-C1", customers[0].id, ownPlan.id),
      own,
    );
    const cancelled = await service.saveContract(
      null,
      contract("NEEDLE-C2", customers[0].id, ownPlan.id),
      own,
    );
    await service.cancelContract(cancelled.id, 1, "Disposable cancel", own);
    await service.saveContract(
      null,
      contract("NEEDLE-C1", customers[1].id, foreignPlan.id),
      foreign,
    );
    const contracts = await service.list("contracts", own, 1, 25, {
      q: "needle",
      status: "ACTIVE",
    });
    assert.equal(contracts.total, 1);
    assert.equal(contracts.items[0].id, ownContract.id);
    assert.equal((await service.list("contracts", own, 1, 25, { status: "CANCELLED" })).total, 1);
    checks.push("contract code/status filters exclude foreign contracts");

    const invoice = (referenceAt: string) => ({
      contractId: ownContract.id,
      dueAt: "2026-11-20",
      referenceAt,
      idempotencyKey: randomUUID(),
      reason: "Disposable invoice",
    });
    const paid = await service.createInvoice(invoice("2026-11-01"), own);
    const open = await service.createInvoice(invoice("2026-12-01"), own);
    await service.invoiceStatus(paid.id, 1, "PAID", "Disposable settlement", own);
    const invoices = await service.list("invoices", own, 1, 25, {
      q: String(open.number).toLowerCase(),
      status: "OPEN",
    });
    assert.equal(invoices.total, 1);
    assert.equal(invoices.items[0].id, open.id);
    assert.equal((await service.list("invoices", own, 1, 25, { status: "PAID" })).total, 1);
    assert.equal(
      (await service.list("invoices", foreign, 1, 25, { q: String(open.number) })).total,
      0,
    );
    assert.equal((await service.list("invoices", own, 1, 25, { q: literal })).total, 0);
    await assert.rejects(service.list("plans", own, 1, 25, { status: "PAID" }));
    checks.push("invoice number/status filters and invalid combinations");
    console.log(
      JSON.stringify({
        result: "SUBSCRIPTIONS_FILTERS_ISOLATED_OK",
        checks,
        elapsedMs: Date.now() - started,
        externalEffects: 0,
      }),
    );
  } finally {
    await db.$disconnect();
  }
}
main().catch(() => {
  console.error("SUBSCRIPTIONS_FILTERS_ISOLATED_FAILED");
  process.exitCode = 1;
});
