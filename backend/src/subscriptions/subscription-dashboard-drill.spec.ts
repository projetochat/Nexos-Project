import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { subscriptionDashboardDetails } from "./subscription-dashboard";
beforeEach(() => vi.stubEnv("TRIXUS_COMMERCIAL_SUBSCRIPTIONS_ENABLED", "true"));
afterEach(() => vi.unstubAllEnvs());
const actor = {
  tenantId: "tenant-a",
  membershipId: "member-a",
  surface: "tenant",
  roleKey: "agent",
  permissions: [
    "subscriptions.dashboard.read",
    "subscriptions.finance.read",
    "subscriptions.contracts.read",
  ],
};
function fixture() {
  const tx = {
    tenant: { findUniqueOrThrow: vi.fn().mockResolvedValue({ timezone: "America/Sao_Paulo" }) },
    commercialProduct: {
      findMany: vi.fn().mockResolvedValue([{ id: "product-a", name: "Produto" }]),
    },
    commercialPlan: {
      findMany: vi.fn().mockResolvedValue([
        {
          id: "plan-a",
          name: "Plano",
          currency: "USD",
          composition: [{ productId: "product-a" }],
        },
      ]),
    },
    commercialContract: {
      findMany: vi.fn().mockResolvedValue([]),
      count: vi.fn().mockResolvedValue(0),
    },
    $queryRaw: vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ total: 0n }]),
  };
  return { tx, db: { $transaction: <T>(fn: (transaction: typeof tx) => T) => fn(tx) } as never };
}
describe("commercial dashboard drill", () => {
  it("keeps owner, effective currency, competence and immutable plan/product snapshots in both invoice reads", async () => {
    const { db, tx } = fixture();
    await subscriptionDashboardDetails(
      db,
      actor as never,
      undefined,
      "BRL",
      new Date("2026-11-18T12:00:00Z"),
      {
        from: "2026-11-01",
        to: "2026-11-02",
        planId: "plan-a",
        productId: "product-a",
        drillGroup: "invoicesStatus",
        drillSegment: "OPEN",
        page: 2,
      },
    );
    expect(tx.$queryRaw).toHaveBeenCalledTimes(2);
    for (const [q] of tx.$queryRaw.mock.calls) {
      for (const value of ["tenant-a", "USD", "plan-a", "product-a", "OPEN"])
        expect(q.values).toContain(value);
      expect(q.values).toContainEqual(new Date("2026-11-03T00:00:00Z"));
      expect(q.sql).toContain('"commercialSnapshot"');
      expect(q.sql).not.toContain("FROM commercial_contracts");
    }
    expect(tx.$queryRaw.mock.calls[0][0].values).toContain(25);
  });
  it("preserves the current non-temporal contract grouping and plan/currency scope", async () => {
    const { db, tx } = fixture();
    await subscriptionDashboardDetails(db, actor as never, undefined, "BRL", new Date(), {
      from: "2026-11-01",
      to: "2026-11-02",
      planId: "plan-a",
      drillGroup: "contractsStatus",
      drillSegment: "ACTIVE",
    });
    expect(tx.commercialContract.findMany.mock.calls[0][0].where).toEqual({
      ownerTenantId: "tenant-a",
      currency: "USD",
      planId: "plan-a",
      status: "ACTIVE",
    });
    expect(tx.$queryRaw).not.toHaveBeenCalled();
  });
  it("requires the record grant beyond the dashboard grant", async () => {
    const { db, tx } = fixture();
    await expect(
      subscriptionDashboardDetails(
        db,
        { ...actor, permissions: ["subscriptions.dashboard.read"] } as never,
        undefined,
        "BRL",
        new Date(),
        { drillGroup: "invoicesStatus", drillSegment: "OPEN" },
      ),
    ).rejects.toMatchObject({ status: 403 });
    expect(tx.$queryRaw).not.toHaveBeenCalled();
  });
  it("rejects excluded card metrics and invalid pagination", async () => {
    const { db } = fixture();
    await expect(
      subscriptionDashboardDetails(db, actor as never, undefined, "BRL", new Date(), {
        drillGroup: "invoiced",
        drillSegment: "OPEN",
      }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      subscriptionDashboardDetails(db, actor as never, undefined, "BRL", new Date(), {
        drillGroup: "invoicesStatus",
        drillSegment: "OPEN",
        page: 0,
      }),
    ).rejects.toMatchObject({ status: 400 });
  });
});
