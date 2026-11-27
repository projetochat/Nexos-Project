import { describe, expect, it, vi } from "vitest";
import { planSnapshot, recordContractRevision, resolveComposition } from "./commercial-composition";
const product = {
  id: "product",
  name: "Chat",
  description: "Chat module",
  icon: "MessageCircle",
  moduleKey: "chat",
  status: "ACTIVE",
  archivedAt: null,
  items: [
    { id: "users", name: "Users", icon: "User", kind: "USERS", archivedAt: null },
    { id: "license", name: "License", icon: "Key", kind: "TENANT_LICENSE", archivedAt: null },
  ],
};
const selection = [
  { productId: "product", items: [{ itemId: "users", quantity: 15, referencePriceCents: 1600 }] },
];
describe("Immutable commercial composition", () => {
  it("freezes names, item types, unit prices and totals independently of catalog mutation", () => {
    const resolved = resolveComposition(selection, [product]);
    const copy = structuredClone(product);
    copy.name = "Changed";
    copy.items[0].name = "Changed";
    expect(resolved[0]).toMatchObject({
      productName: "Chat",
      totalCents: 24000,
      items: [
        {
          itemName: "Users",
          kind: "USERS",
          quantity: 15,
          referencePriceCents: 1600,
          totalCents: 24000,
        },
      ],
    });
    expect(resolved[0].productName).not.toBe(copy.name);
  });
  it.each([0, 2, -1, 0.5])("rejects a general tenant license quantity of %s", (quantity) => {
    expect(() =>
      resolveComposition(
        [
          {
            productId: "product",
            items: [{ itemId: "license", quantity, referencePriceCents: 100 }],
          },
        ],
        [product],
      ),
    ).toThrow();
  });
  it("accepts a general license once without inventing user entitlements", () => {
    const resolved = resolveComposition(
      [
        {
          productId: "product",
          items: [{ itemId: "license", quantity: 1, referencePriceCents: 100 }],
        },
      ],
      [product],
    );
    expect(resolved[0].items[0].totalCents).toBe(100);
    expect(resolved[0]).not.toHaveProperty("features");
    expect(resolved[0]).not.toHaveProperty("limits");
  });
  it("rejects another product's item, duplicate products, inactive and archived products", () => {
    expect(() =>
      resolveComposition(
        [
          {
            productId: "product",
            items: [{ itemId: "foreign", quantity: 1, referencePriceCents: 0 }],
          },
        ],
        [product],
      ),
    ).toThrow();
    expect(() => resolveComposition([...selection, ...selection], [product])).toThrow();
    expect(() => resolveComposition(selection, [{ ...product, status: "INACTIVE" }])).toThrow();
    expect(() => resolveComposition(selection, [{ ...product, archivedAt: new Date() }])).toThrow();
  });
  it("rejects fractional prices and overflowing totals", () => {
    expect(() =>
      resolveComposition(
        [
          {
            productId: "product",
            items: [{ itemId: "users", quantity: 1, referencePriceCents: 0.5 }],
          },
        ],
        [product],
      ),
    ).toThrow();
    expect(() =>
      resolveComposition(
        [
          {
            productId: "product",
            items: [{ itemId: "users", quantity: 1000000, referencePriceCents: 2147483647 }],
          },
        ],
        [product],
      ),
    ).toThrow();
  });
  it("keeps an unknown composition explicitly null in a legacy plan snapshot", () => {
    expect(
      planSnapshot({
        id: "p",
        code: "p",
        name: "Legacy",
        description: null,
        billingPeriod: "MONTHLY",
        priceCents: 500,
        currency: "BRL",
        trialDays: 0,
        features: { chat: false },
        limits: { maxUsers: 3 },
      }),
    ).toMatchObject({ composition: null, features: { chat: false }, limits: { maxUsers: 3 } });
  });
  it("writes an immutable revision through the transaction with no live plan relation", async () => {
    const create = vi.fn().mockResolvedValue({});
    await recordContractRevision(
      { subscriptionRevision: { create } } as never,
      {
        id: "s",
        revision: 2,
        commercialSnapshot: null,
        limitsSnapshot: { maxUsers: 3 },
        plan: { name: "Changed now" },
      },
      "actor",
      "Confirmed change",
    );
    expect(create).toHaveBeenCalledWith({
      data: {
        subscriptionId: "s",
        number: 2,
        actorUserId: "actor",
        reason: "Confirmed change",
        snapshot: {
          id: "s",
          revision: 2,
          commercialSnapshot: null,
          limitsSnapshot: { maxUsers: 3 },
        },
      },
    });
  });
});
