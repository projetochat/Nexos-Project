import "reflect-metadata";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaClient, Prisma } from "../src/generated/prisma";
import { SubscriptionsService } from "../src/subscriptions/subscriptions.service";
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
    const service = new SubscriptionsService(db as never);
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
    console.log(JSON.stringify({ status: "passed", database: url.pathname, checks }));
  } finally {
    await db.$disconnect();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
