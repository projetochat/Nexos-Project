import "reflect-metadata";
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  subscriptionDashboard,
  nominalToday,
  readSubscriptionDashboard,
  saveSubscriptionDashboard,
} from "./subscription-dashboard";
import { SubscriptionsController } from "./subscriptions.controller";
import { PERMISSIONS_KEY } from "../auth/permissions.decorator";
beforeEach(() => vi.stubEnv("TRIXUS_COMMERCIAL_SUBSCRIPTIONS_ENABLED", "true"));
afterEach(() => vi.unstubAllEnvs());
const current = {
  membershipId: "membership-a",
  tenantId: "tenant-a",
  surface: "tenant",
  roleKey: "agent",
  permissions: ["subscriptions.dashboard.read", "subscriptions.dashboard.configure"],
} as Parameters<typeof subscriptionDashboard>[1];
function fixture(
  rows: Array<{
    status: string;
    count: number;
    totalCents: string;
    paidCents: string;
    outstandingCents: string;
    overdueCents: string;
  }>,
) {
  const tx = {
    tenant: { findUniqueOrThrow: vi.fn().mockResolvedValue({ timezone: "America/Sao_Paulo" }) },
    commercialProduct: {
      count: vi.fn().mockResolvedValue(2),
      findMany: vi.fn().mockResolvedValue([]),
    },
    commercialPlan: {
      count: vi.fn().mockResolvedValue(1),
      findMany: vi.fn().mockResolvedValue([]),
    },
    commercialContract: {
      count: vi.fn().mockResolvedValue(1),
      groupBy: vi.fn().mockResolvedValue([{ status: "ACTIVE", _count: { _all: 1 } }]),
    },
    $queryRaw: vi.fn().mockResolvedValue(rows),
  };
  return {
    tx,
    db: { $transaction: vi.fn((fn) => fn(tx)) } as Parameters<typeof subscriptionDashboard>[0] & {
      $transaction: ReturnType<typeof vi.fn>;
    },
  };
}
it("agrega competência, ignora anuladas e mantém a data nominal da tenant", async () => {
  const { tx, db } = fixture([
    {
      status: "OPEN",
      count: 4,
      totalCents: "66000",
      paidCents: "0",
      outstandingCents: "66000",
      overdueCents: "16000",
    },
    {
      status: "PAID",
      count: 1,
      totalCents: "40000",
      paidCents: "40000",
      outstandingCents: "0",
      overdueCents: "0",
    },
    {
      status: "VOID",
      count: 1,
      totalCents: "50000",
      paidCents: "0",
      outstandingCents: "50000",
      overdueCents: "50000",
    },
  ]);
  const result = await subscriptionDashboard(
    db,
    current,
    "2026-11",
    "BRL",
    new Date("2026-11-13T01:30:00Z"),
  );
  expect(result.totals).toEqual({
    invoicedCents: 106000,
    paidCents: 40000,
    outstandingCents: 66000,
    overdueCents: 16000,
  });
  expect(tx.$queryRaw.mock.calls[0][0].values).toEqual([
    new Date("2026-11-12T00:00:00Z"),
    "tenant-a",
    "BRL",
    new Date("2026-11-01T00:00:00Z"),
    new Date("2026-12-01T00:00:00Z"),
  ]);
  expect(tx.commercialProduct.count).toHaveBeenCalledWith({
    where: { ownerTenantId: "tenant-a", status: "ACTIVE", archivedAt: null },
  });
  expect(db.$transaction.mock.calls[0][1]).toEqual({ isolationLevel: "RepeatableRead" });
});
it("separa moeda e suporta total acima de Int32", async () => {
  expect(nominalToday("America/Sao_Paulo", new Date("2026-11-13T01:30:00Z"))).toBe("2026-11-12");
  const { db } = fixture([
    {
      status: "PAID",
      count: 2,
      totalCents: "4294967294",
      paidCents: "4294967294",
      outstandingCents: "0",
      overdueCents: "0",
    },
  ]);
  expect((await subscriptionDashboard(db, current, "2026-11", "USD")).totals.paidCents).toBe(
    4294967294,
  );
});
it("recusa portal, moeda inválida e valor sem precisão segura", async () => {
  const { db } = fixture([
    {
      status: "PAID",
      count: 2,
      totalCents: "9007199254740992",
      paidCents: "0",
      outstandingCents: "0",
      overdueCents: "0",
    },
  ]);
  await expect(
    subscriptionDashboard(db, { ...current, roleKey: "customer_portal" }),
  ).rejects.toMatchObject({ status: 403 });
  await expect(subscriptionDashboard(db, current, "2026-11", "BRL; DROP")).rejects.toMatchObject({
    status: 400,
  });
  await expect(subscriptionDashboard(db, current, "2026-11", "BRL")).rejects.toMatchObject({
    status: 503,
  });
});
it("separa permissões de leitura/escrita e usa tenant da sessão", async () => {
  expect(Reflect.getMetadata(PERMISSIONS_KEY, SubscriptionsController.prototype.dashboard)).toEqual(
    ["subscriptions.dashboard.read"],
  );
  expect(
    Reflect.getMetadata(
      PERMISSIONS_KEY,
      SubscriptionsController.prototype.updateDashboardConfiguration,
    ),
  ).toEqual(["subscriptions.dashboard.read", "subscriptions.dashboard.configure"]);
  await expect(
    saveSubscriptionDashboard(
      {} as Parameters<typeof saveSubscriptionDashboard>[0],
      { ...current, permissions: [] },
      0,
      null,
    ),
  ).rejects.toMatchObject({ status: 403 });
  const db = { $queryRaw: vi.fn().mockResolvedValue([]) };
  expect(
    (
      await readSubscriptionDashboard(
        db as Parameters<typeof readSubscriptionDashboard>[0],
        current,
      )
    ).components,
  ).toBeNull();
  expect(db.$queryRaw.mock.calls[0][0].values).toEqual(["tenant-a"]);
});

it("mantém gate comercial e recusa sessão sem vínculo interno antes de consultar banco", async () => {
  vi.stubEnv("TRIXUS_COMMERCIAL_SUBSCRIPTIONS_ENABLED", "false");
  await expect(
    subscriptionDashboard({} as Parameters<typeof subscriptionDashboard>[0], current),
  ).rejects.toMatchObject({ status: 503 });
  vi.stubEnv("TRIXUS_COMMERCIAL_SUBSCRIPTIONS_ENABLED", "true");
  for (const invalid of [
    { ...current, membershipId: undefined },
    { ...current, portalAccessId: "portal" },
  ]) {
    await expect(
      subscriptionDashboard({} as Parameters<typeof subscriptionDashboard>[0], invalid),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      readSubscriptionDashboard({} as Parameters<typeof readSubscriptionDashboard>[0], invalid),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      saveSubscriptionDashboard(
        {} as Parameters<typeof saveSubscriptionDashboard>[0],
        invalid,
        0,
        null,
      ),
    ).rejects.toMatchObject({ status: 403 });
  }
});

it("filtra plano da tenant e intervalo nominal inclusivo sem misturar moedas", async () => {
  const { db, tx } = fixture([]);
  tx.commercialPlan.findMany.mockResolvedValue([
    { id: "plan-a", name: "Plano", currency: "USD", composition: [{ productId: "p-a" }] },
  ] as never);
  const result = await subscriptionDashboard(
    db,
    current,
    undefined,
    "BRL",
    new Date("2026-11-15T12:00:00Z"),
    { planId: "plan-a", from: "2026-11-14", to: "2026-11-15" },
  );
  expect(result.currency).toBe("USD");
  expect(tx.commercialContract.count).toHaveBeenCalledWith({
    where: { ownerTenantId: "tenant-a", status: "ACTIVE", currency: "USD", planId: "plan-a" },
  });
  expect(tx.$queryRaw.mock.calls[0][0].values).toContainEqual(new Date("2026-11-16T00:00:00Z"));
  expect(tx.$queryRaw.mock.calls[0][0].values).toContain("plan-a");
  expect(tx.commercialProduct.count).toHaveBeenCalledWith({
    where: { ownerTenantId: "tenant-a", status: "ACTIVE", archivedAt: null, id: { in: ["p-a"] } },
  });
});
it("recusa plano externo, datas inválidas, incompletas ou invertidas", async () => {
  const { db } = fixture([]);
  for (const filters of [
    { planId: "external" },
    { from: "2026-02-30", to: "2026-03-02" },
    { from: "2026-11-15" },
    { from: "2026-11-16", to: "2026-11-15" },
  ])
    await expect(
      subscriptionDashboard(db, current, undefined, "BRL", new Date(), filters),
    ).rejects.toMatchObject({ status: 400 });
});

it("produto restringe planos e contratos da própria tenant e recusa combinações incompatíveis", async () => {
  const { db, tx } = fixture([]);
  tx.commercialProduct.findMany.mockResolvedValue([{ id: "p-a", name: "Produto" }] as never);
  tx.commercialPlan.findMany.mockResolvedValue([
    { id: "plan-a", name: "Plano A", currency: "BRL", composition: [{ productId: "p-a" }] },
    { id: "plan-b", name: "Plano B", currency: "BRL", composition: [] },
  ] as never);
  const result = await subscriptionDashboard(db, current, undefined, "BRL", new Date(), {
    productId: "p-a",
  });
  expect(result.filters.plans.map((plan) => plan.id)).toEqual(["plan-a"]);
  expect(tx.commercialContract.count).toHaveBeenCalledWith({
    where: {
      ownerTenantId: "tenant-a",
      status: "ACTIVE",
      currency: "BRL",
      planId: { in: ["plan-a"] },
    },
  });
  await expect(
    subscriptionDashboard(db, current, undefined, "BRL", new Date(), {
      productId: "p-a",
      planId: "plan-b",
    }),
  ).rejects.toMatchObject({ status: 400 });
  await expect(
    subscriptionDashboard(db, current, undefined, "BRL", new Date(), { productId: "external" }),
  ).rejects.toMatchObject({ status: 400 });
});

it("usa o snapshot imutável da fatura para plano/produto, preservando histórico após alterações do contrato", async () => {
  const { db, tx } = fixture([]);
  tx.commercialProduct.findMany.mockResolvedValue([{ id: "p-a", name: "Produto" }] as never);
  tx.commercialPlan.findMany.mockResolvedValue([
    { id: "plan-a", name: "Plano", currency: "BRL", composition: [{ productId: "p-a" }] },
  ] as never);
  await subscriptionDashboard(db, current, undefined, "BRL", new Date(), {
    planId: "plan-a",
    productId: "p-a",
  });
  const sql = tx.$queryRaw.mock.calls[0][0].sql;
  expect(sql).toContain('"commercialSnapshot"');
  expect(sql).toContain("->'plan'->>'id'");
  expect(sql).toContain("jsonb_array_elements");
  expect(sql).not.toContain("FROM commercial_contracts");
});
