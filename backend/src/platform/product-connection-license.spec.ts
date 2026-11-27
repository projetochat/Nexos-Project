import { describe, expect, it, vi } from "vitest";
import {
  assertProductConnectionUse,
  ProductConnectionLicenseService,
} from "./product-connection-license.service";
const current = { tenantId: "tenant", userId: "actor", roleKey: "tenant_admin" } as never;
const product = (connections = 1, moduleKey = "chat", productId = "product") => ({
  productId,
  moduleKey,
  items: [{ kind: "CONNECTIONS", quantity: connections }],
});
function fixture(snapshot: unknown = [product()]) {
  const db = {
    $queryRaw: vi.fn(async () => []),
    $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn(db)),
    tenant: { findUnique: vi.fn(async () => ({ status: "ACTIVE" })) },
    tenantSubscription: {
      findFirst: vi.fn(async () => ({
        compositionSnapshot: snapshot,
        limitsSnapshot: {},
        featuresSnapshot: { chat: true, campaigns: true },
        tenant: { featureOverrides: {}, limitOverrides: {} },
        plan: { code: "test" },
      })),
    },
    messagingConnection: { findFirst: vi.fn(async () => ({ id: "connection" })) },
    productConnectionAccess: {
      findFirst: vi.fn(async (_query: unknown) => ({ productId: "product" })),
      findMany: vi.fn(async () => []),
      count: vi.fn(async () => 0),
      updateMany: vi.fn(async () => ({ count: 0 })),
      upsert: vi.fn(async () => ({})),
    },
  };
  return db;
}
describe("contractual connection allocation", () => {
  it("preserves legacy without querying allocations", async () => {
    const db = fixture(null);
    await assertProductConnectionUse(db as never, "tenant", "connection", "chat");
    expect(db.productConnectionAccess.findFirst).not.toHaveBeenCalled();
  });
  it("does not convert general license to connection quota", async () => {
    const db = fixture([
      { productId: "product", moduleKey: "chat", items: [{ kind: "TENANT_LICENSE", quantity: 1 }] },
    ]);
    await expect(
      assertProductConnectionUse(db as never, "tenant", "connection", "chat"),
    ).rejects.toMatchObject({ response: { code: "PRODUCT_CONNECTION_NOT_LICENSED" } });
  });
  it("requires active own-tenant allocation", async () => {
    const db = fixture();
    db.productConnectionAccess.findFirst.mockResolvedValue(null as never);
    await expect(
      assertProductConnectionUse(db as never, "tenant", "connection", "chat"),
    ).rejects.toMatchObject({ response: { code: "PRODUCT_CONNECTION_ACCESS_REQUIRED" } });
    expect(db.productConnectionAccess.findFirst.mock.calls[0][0]).toMatchObject({
      where: { tenantId: "tenant", connectionId: "connection", active: true },
    });
  });
  it("does not borrow another product quota and checks before writes", async () => {
    const db = fixture([product(1), product(10, "campaigns", "campaign")]);
    db.productConnectionAccess.count.mockResolvedValue(1);
    await expect(
      new ProductConnectionLicenseService(db as never).replace(
        "connection",
        { productIds: ["product"] },
        current,
      ),
    ).rejects.toMatchObject({ response: { code: "PRODUCT_CONNECTION_LIMIT_REACHED" } });
    expect(db.productConnectionAccess.upsert).not.toHaveBeenCalled();
    expect(db.productConnectionAccess.updateMany).not.toHaveBeenCalled();
  });
  it("checks all quotas before any writes", async () => {
    const db = fixture([product(1), product(1, "campaigns", "campaign")]);
    db.productConnectionAccess.count.mockResolvedValueOnce(0).mockResolvedValueOnce(1);
    await expect(
      new ProductConnectionLicenseService(db as never).replace(
        "connection",
        { productIds: ["product", "campaign"] },
        current,
      ),
    ).rejects.toThrow();
    expect(db.productConnectionAccess.upsert).not.toHaveBeenCalled();
  });
  it("rejects foreign or out-of-scope connection", async () => {
    const db = fixture();
    db.messagingConnection.findFirst.mockResolvedValue(null as never);
    await expect(
      new ProductConnectionLicenseService(db as never).replace(
        "foreign",
        { productIds: ["product"] },
        current,
      ),
    ).rejects.toThrow();
    expect(db.productConnectionAccess.upsert).not.toHaveBeenCalled();
  });
  it("allocates under contract row lock", async () => {
    const db = fixture();
    await new ProductConnectionLicenseService(db as never).replace(
      "connection",
      { productIds: ["product"] },
      current,
    );
    expect(db.$queryRaw).toHaveBeenCalledOnce();
    expect(db.productConnectionAccess.upsert).toHaveBeenCalledOnce();
  });
  it("fails closed for existing allocations above amended quota", async () => {
    const db = fixture();
    db.productConnectionAccess.count.mockResolvedValue(2);
    await expect(
      assertProductConnectionUse(db as never, "tenant", "connection", "chat"),
    ).rejects.toMatchObject({ response: { code: "PRODUCT_CONNECTION_LIMIT_REACHED" } });
  });
});

it("uses the Chat connection allocation for Campaigns without requiring a legacy Campaign product link", async () => {
  const db = fixture([product(1), product(1, "campaigns", "legacy-campaign")]);
  await expect(
    assertProductConnectionUse(db as never, "tenant", "connection", "campaigns"),
  ).resolves.toBeUndefined();
  expect(db.productConnectionAccess.findFirst).toHaveBeenCalledWith(
    expect.objectContaining({
      where: expect.objectContaining({
        tenantId: "tenant",
        connectionId: "connection",
        productId: { in: ["product"] },
      }),
    }),
  );
});

it("honors an explicit tenant connection override without rewriting the contract or granting a missing link", async () => {
  const db = fixture([product(1)]);
  db.tenant.findUnique.mockResolvedValue({
    status: "ACTIVE",
    limitOverrides: { maxConnections: 3 },
  } as never);
  db.productConnectionAccess.count.mockResolvedValue(3);
  await expect(
    assertProductConnectionUse(db as never, "tenant", "connection", "chat"),
  ).resolves.toBeUndefined();
  db.productConnectionAccess.count.mockResolvedValue(4);
  await expect(
    assertProductConnectionUse(db as never, "tenant", "connection", "chat"),
  ).rejects.toMatchObject({ response: { code: "PRODUCT_CONNECTION_LIMIT_REACHED" } });
  db.productConnectionAccess.findFirst.mockResolvedValue(null as never);
  await expect(
    assertProductConnectionUse(db as never, "tenant", "connection", "chat"),
  ).rejects.toMatchObject({ response: { code: "PRODUCT_CONNECTION_ACCESS_REQUIRED" } });
  expect(db.productConnectionAccess.upsert).not.toHaveBeenCalled();
});
it("applies the tenant override when explicitly allocating a licensed connection", async () => {
  const db = fixture([product(1)]);
  db.tenant.findUnique.mockResolvedValue({
    status: "ACTIVE",
    limitOverrides: { maxConnections: 3 },
  } as never);
  db.productConnectionAccess.count.mockResolvedValue(2);
  await expect(
    new ProductConnectionLicenseService(db as never).replace(
      "connection",
      { productIds: ["product"] },
      current,
    ),
  ).resolves.toEqual({ connectionId: "connection", productIds: ["product"] });
  expect(db.productConnectionAccess.upsert).toHaveBeenCalledOnce();
});
