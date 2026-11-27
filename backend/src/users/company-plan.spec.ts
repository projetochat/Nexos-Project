import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { companyPlan } from "./company-plan";
beforeEach(() => vi.stubEnv("TRIXUS_CONTROL_ENTITLEMENTS_ENABLED", "false"));
afterEach(() => vi.unstubAllEnvs());
const count = (n: number) => ({ count: vi.fn().mockResolvedValue(n) });
describe("master plan projection", () => {
  it("separates frozen contracted quantities from tenant overrides and current usage", async () => {
    const db = {
      tenantSubscription: {
        findFirst: vi.fn().mockResolvedValue({
          id: "subscription-a",
          status: "ACTIVE",
          startsAt: new Date(),
          currentPeriodEnd: new Date(),
          indefinite: false,
          plan: { name: "Catálogo alterado", code: "BASIC" },
          commercialSnapshot: { name: "Básico contratado" },
          limitsSnapshot: { maxUsers: 15, maxConnections: 1 },
          compositionSnapshot: [
            {
              productId: "chat",
              productName: "Chat",
              moduleKey: "chat",
              items: [
                { kind: "TENANT_LICENSE", quantity: 1 },
                { kind: "USERS", quantity: 15 },
                { kind: "CONNECTIONS", quantity: 1 },
              ],
            },
          ],
        }),
      },
      tenantMembership: count(4),
      messagingConnection: count(2),
      department: count(3),
      contact: count(10),
    };
    const entitlements = {
      getEntitlements: vi.fn().mockResolvedValue({ limits: { maxUsers: 15, maxConnections: 3 } }),
    };
    const result = await companyPlan(db as never, entitlements as never, "tenant-a");
    expect(result.subscription?.planName).toBe("Básico contratado");
    expect(result.contractedLimits.maxConnections).toBe(1);
    expect(result.effectiveLimits?.maxConnections).toBe(3);
    expect(result.usage.connections).toBe(2);
    expect(result.licensing.products[0]).toMatchObject({ licenses: 1, users: 15, connections: 1 });
    for (const table of [db.tenantMembership, db.messagingConnection, db.department, db.contact])
      expect(table.count).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ tenantId: "tenant-a" }) }),
      );
    expect(db.tenantSubscription.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ tenantId: "tenant-a" }) }),
    );
    expect(result).not.toHaveProperty("compositionSnapshot");
  });
  it("reports an unlinked plan without creating one or calling licensed operations", async () => {
    const db = {
      tenantSubscription: { findFirst: vi.fn().mockResolvedValue(null) },
      tenantMembership: count(1),
      messagingConnection: count(0),
      department: count(0),
      contact: count(0),
    };
    const entitlements = { getEntitlements: vi.fn() };
    expect(await companyPlan(db as never, entitlements as never, "tenant-a")).toMatchObject({
      subscription: null,
      effectiveLimits: null,
      licensing: { legacy: true },
    });
    expect(entitlements.getEntitlements).not.toHaveBeenCalled();
  });
});
