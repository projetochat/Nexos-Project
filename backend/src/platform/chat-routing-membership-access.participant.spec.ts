import { describe, it, expect, vi } from "vitest";
vi.mock("../control/control-policy", () => ({ readControlPolicy: vi.fn(async () => null) }));
import { licensedChatRoutingMembers } from "./chat-routing-membership-access.participant";
function fixture(
  composition: unknown,
  options: { chat?: boolean; used?: number; assignments?: string[]; active?: boolean } = {},
) {
  return {
    tenant: {
      findUnique: vi.fn(async () => ({
        status: options.active === false ? "SUSPENDED" : "ACTIVE",
        featureOverrides: null,
      })),
    },
    tenantSubscription: {
      findFirst: vi.fn(async () => ({
        featuresSnapshot: { chat: options.chat !== false },
        compositionSnapshot: composition,
      })),
    },
    productMembershipAccess: {
      count: vi.fn(async () => options.used ?? 1),
      findMany: vi.fn(async () =>
        (options.assignments ?? ["a"]).map((membershipId) => ({ membershipId })),
      ),
    },
  } as Parameters<typeof licensedChatRoutingMembers>[0];
}
const product = (items: unknown[]) => [{ productId: "chat-product", moduleKey: "chat", items }];
describe("Chat routing licence boundary", () => {
  it("preserves legacy access without creating allocations", async () => {
    const tx = fixture(null);
    expect([...(await licensedChatRoutingMembers(tx, "t", ["a", "b"]))]).toEqual(["a", "b"]);
    expect(tx.productMembershipAccess.findMany).not.toHaveBeenCalled();
  });
  it("requires explicit allocated seats for a product licence", async () => {
    const tx = fixture(product([{ kind: "USERS", quantity: 2 }]));
    expect([...(await licensedChatRoutingMembers(tx, "t", ["a", "b"]))]).toEqual(["a"]);
    expect(tx.productMembershipAccess.count).toHaveBeenCalledTimes(1);
  });
  it("preserves tenant-wide licences", async () => {
    expect([
      ...(await licensedChatRoutingMembers(
        fixture(product([{ kind: "TENANT_LICENSE", quantity: 1 }])),
        "t",
        ["a", "b"],
      )),
    ]).toEqual(["a", "b"]);
  });
  it("denies an overallocated product", async () => {
    expect(
      (
        await licensedChatRoutingMembers(
          fixture(product([{ kind: "USERS", quantity: 1 }]), { used: 2 }),
          "t",
          ["a"],
        )
      ).size,
    ).toBe(0);
  });
  it.each([[], {}, product([{ kind: "USERS", quantity: 0 }])])(
    "does not infer access from an invalid or empty composition",
    async (composition) => {
      expect((await licensedChatRoutingMembers(fixture(composition), "t", ["a"])).size).toBe(0);
    },
  );
  it("denies disabled Chat and inactive tenants", async () => {
    expect(
      (await licensedChatRoutingMembers(fixture(null, { chat: false }), "t", ["a"])).size,
    ).toBe(0);
    expect(
      (await licensedChatRoutingMembers(fixture(null, { active: false }), "t", ["a"])).size,
    ).toBe(0);
  });
});
