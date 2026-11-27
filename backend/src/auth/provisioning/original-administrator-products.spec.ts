import type { Prisma } from "../../generated/prisma";
import { describe, expect, it, vi } from "vitest";
import { reserveOriginalAdministratorProducts } from "../../control/original-administrator-products.participant";
function setup() {
  const marker = { version: 1, tenantId: "t", membershipId: "m", userId: "u" };
  const member = {
    id: "m",
    tenantId: "t",
    userId: "u",
    status: "ACTIVE",
    role: { key: "tenant_admin", active: true },
    user: { status: "ACTIVE" },
    tenant: { featureOverrides: {} },
  };
  const product = {
    productId: "p",
    moduleKey: "chat",
    items: [
      { kind: "USERS", quantity: 15 },
      { kind: "CONNECTIONS", quantity: 1 },
    ],
  };
  const tx = {
    $queryRaw: vi.fn(async (query: Prisma.Sql) =>
      query.sql.includes("claim_original") ? [{ marker }] : [{ id: "t" }],
    ),
    platformSetting: {
      findUnique: vi.fn().mockResolvedValue({ value: marker }),
      findMany: vi.fn().mockResolvedValue([]),
    },
    tenantMembership: {
      findFirst: vi.fn().mockResolvedValue(member),
      findMany: vi.fn().mockResolvedValue([member]),
    },
    tenantSubscription: {
      findFirst: vi
        .fn()
        .mockResolvedValue({ featuresSnapshot: { chat: true }, compositionSnapshot: [product] }),
    },
    productMembershipAccess: {
      findMany: vi.fn().mockResolvedValue([]),
      count: vi.fn().mockResolvedValue(0),
      upsert: vi.fn().mockResolvedValue({}),
    },
    platformAuditLog: { create: vi.fn().mockResolvedValue({}) },
  };
  return { tx, input: { tenantId: "t", membershipId: "m", userId: "u" }, product };
}
describe("original administrator seats", () => {
  it("locks tenant, reserves a contracted seat and audits inside caller transaction", async () => {
    const f = setup();
    await reserveOriginalAdministratorProducts(f.tx as never, f.input);
    expect(f.tx.productMembershipAccess.upsert).toHaveBeenCalledWith({
      where: {
        tenantId_productId_membershipId: { tenantId: "t", membershipId: "m", productId: "p" },
      },
      create: { tenantId: "t", membershipId: "m", productId: "p", createdByUserId: "u" },
      update: { active: true },
    });
    expect(f.tx.platformAuditLog.create).toHaveBeenCalledOnce();
    expect(f.tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      f.tx.productMembershipAccess.count.mock.invocationCallOrder[0],
    );
  });
  it("is idempotent for existing active assignment", async () => {
    const f = setup();
    f.tx.productMembershipAccess.findMany.mockResolvedValue([{ productId: "p" }]);
    await reserveOriginalAdministratorProducts(f.tx as never, f.input);
    expect(f.tx.productMembershipAccess.upsert).not.toHaveBeenCalled();
    expect(f.tx.platformAuditLog.create).not.toHaveBeenCalled();
  });
  it("rejects full quota without evicting another user", async () => {
    const f = setup();
    f.tx.productMembershipAccess.count.mockResolvedValue(15);
    await expect(
      reserveOriginalAdministratorProducts(f.tx as never, f.input),
    ).rejects.toMatchObject({ response: { code: "PRODUCT_USERS_LIMIT_REACHED" } });
    expect(f.tx.productMembershipAccess.upsert).not.toHaveBeenCalled();
  });
  it("never assigns secondary administrator or mismatched identity", async () => {
    for (const input of [
      { tenantId: "t", membershipId: "secondary", userId: "u" },
      { tenantId: "t", membershipId: "m", userId: "other" },
    ]) {
      const f = setup();
      await reserveOriginalAdministratorProducts(f.tx as never, input);
      expect(f.tx.productMembershipAccess.upsert).not.toHaveBeenCalled();
    }
  });
  it("rejects inactive original membership", async () => {
    const f = setup();
    f.tx.tenantMembership.findFirst.mockResolvedValueOnce(null as never);
    await expect(reserveOriginalAdministratorProducts(f.tx as never, f.input)).rejects.toThrow(
      "inativo",
    );
    expect(f.tx.productMembershipAccess.upsert).not.toHaveBeenCalled();
  });
  it("preserves legacy contracts, disabled modules, tenant licenses and zero seats", async () => {
    for (const sub of [
      { featuresSnapshot: { chat: true }, compositionSnapshot: null },
      {
        featuresSnapshot: { chat: false },
        compositionSnapshot: [
          { productId: "p", moduleKey: "chat", items: [{ kind: "USERS", quantity: 1 }] },
        ],
      },
      {
        featuresSnapshot: { chat: true },
        compositionSnapshot: [
          { productId: "p", moduleKey: "chat", items: [{ kind: "TENANT_LICENSE", quantity: 1 }] },
        ],
      },
      {
        featuresSnapshot: { chat: true },
        compositionSnapshot: [
          { productId: "p", moduleKey: "chat", items: [{ kind: "USERS", quantity: 0 }] },
        ],
      },
    ]) {
      const f = setup();
      f.tx.tenantSubscription.findFirst.mockResolvedValue(sub as never);
      await reserveOriginalAdministratorProducts(f.tx as never, f.input);
      expect(f.tx.productMembershipAccess.upsert).not.toHaveBeenCalled();
    }
  });
  it("validates all contracted products before the first write", async () => {
    const f = setup();
    f.tx.tenantSubscription.findFirst.mockResolvedValue({
      featuresSnapshot: { chat: true, tickets: true },
      compositionSnapshot: [
        f.product,
        { productId: "tickets-p", moduleKey: "tickets", items: [{ kind: "USERS", quantity: 2 }] },
      ],
    } as never);
    f.tx.productMembershipAccess.count.mockResolvedValueOnce(0).mockResolvedValueOnce(2);
    await expect(
      reserveOriginalAdministratorProducts(f.tx as never, f.input),
    ).rejects.toMatchObject({ status: 409 });
    expect(f.tx.productMembershipAccess.upsert).not.toHaveBeenCalled();
  });
  it("uses the protected original marker and fails closed if malformed", async () => {
    const f = setup();
    f.tx.platformSetting.findUnique.mockResolvedValue({ value: { tenantId: "t" } } as never);
    await expect(reserveOriginalAdministratorProducts(f.tx as never, f.input)).rejects.toThrow();
    expect(f.tx.productMembershipAccess.upsert).not.toHaveBeenCalled();
  });
});
