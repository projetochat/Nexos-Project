import { describe, expect, it } from "vitest";
import { readProductLicenses } from "./product-license";
import { moduleAwarePermissions } from "../auth/effective-permissions";
const product = (moduleKey = "chat", quantity = 15, kind = "USERS") => ({
  productId: "p",
  moduleKey,
  items: [{ kind, quantity }],
});
describe("frozen product allocations", () => {
  it("preserves legacy and rejects unknown products", () => {
    expect(readProductLicenses(null).legacy).toBe(true);
    expect(readProductLicenses([product("future")]).products).toEqual([]);
  });
  it("keeps seats independent from legacy global quota", () => {
    expect(readProductLicenses([product()]).products[0].users).toBe(15);
  });
  it("does not merge duplicated metric definitions", () => {
    const p = product();
    p.items.push({ kind: "USERS", quantity: 1 });
    expect(readProductLicenses([p]).products).toEqual([]);
  });
  it("recognizes general tenant license only at quantity one", () => {
    expect(
      readProductLicenses([product("chat", 1, "TENANT_LICENSE")]).products[0].tenantLicense,
    ).toBe(true);
    expect(readProductLicenses([product("chat", 2, "TENANT_LICENSE")]).products).toEqual([]);
  });
  it("preserves shared administration but requires the Tickets allocation for AI", async () => {
    const db = {
      tenantSubscription: {
        findFirst: async () => ({
          featuresSnapshot: { chat: true, tickets: true, campaigns: true },
          compositionSnapshot: [product()],
        }),
      },
      productMembershipAccess: { findMany: async () => [], count: async () => 0 },
    };
    const permissions = await moduleAwarePermissions(
      db,
      "t",
      {},
      { key: "tenant_admin", permissions: [] },
      "m",
    );
    expect(permissions).toContain("users.update");
    expect(permissions).toContain("contacts.read");
    expect(permissions).not.toContain("ai_agents.read");
    expect(permissions).not.toContain("conversations.read");
  });
  it("grants matching seats and fails closed above quota", async () => {
    let count = 15;
    const db = {
      tenantSubscription: {
        findFirst: async () => ({
          featuresSnapshot: { chat: true },
          compositionSnapshot: [product()],
        }),
      },
      productMembershipAccess: {
        findMany: async () => [{ productId: "p" }],
        count: async () => count,
      },
    };
    const role = { key: "tenant_admin", permissions: [] };
    expect(await moduleAwarePermissions(db, "t", {}, role, "m")).toContain("conversations.read");
    count = 16;
    expect(await moduleAwarePermissions(db, "t", {}, role, "m")).not.toContain(
      "conversations.read",
    );
  });
});
