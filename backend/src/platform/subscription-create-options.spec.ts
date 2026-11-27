import type { Prisma } from "../generated/prisma";
import { describe, it, expect, vi } from "vitest";
import {
  subscriptionCreateOptions,
  subscriptionCommercialSnapshot,
  assertSubscriptionTenantSlugAvailable,
  requestedSubscriptionTenantSlug,
} from "./subscription-create-options";
describe("explicit subscription billing and tenant identifier", () => {
  it("preserves legacy behavior when no override was sent", () => {
    expect(subscriptionCreateOptions({})).toEqual({});
    expect(subscriptionCommercialSnapshot({ billingPeriod: "MANUAL", name: "Sold" }, {})).toEqual({
      billingPeriod: "MANUAL",
      name: "Sold",
    });
    expect(requestedSubscriptionTenantSlug({ name: "Sold" })).toBeUndefined();
  });
  it("stores type and identifier without losing the sold plan snapshot", () => {
    expect(
      subscriptionCommercialSnapshot(
        { billingPeriod: "MONTHLY", priceCents: 32700, name: "Sold" },
        { billingPeriod: "YEARLY", tenantSlug: "goldtek-2" },
      ),
    ).toEqual({
      billingPeriod: "YEARLY",
      priceCents: 32700,
      name: "Sold",
      tenantSlug: "goldtek-2",
    });
    expect(requestedSubscriptionTenantSlug({ tenantSlug: "goldtek-2" })).toBe("goldtek-2");
  });
  it.each([
    "",
    "aa",
    "with space",
    "acentuação",
    "with.dot",
    "with_underscore",
    "-start",
    "end-",
    "a".repeat(64),
  ])("rejects invalid tenant identifier %s", (tenantSlug) =>
    expect(() => subscriptionCreateOptions({ tenantSlug })).toThrow(),
  );
  it("normalizes uppercase identifiers before validation", () =>
    expect(subscriptionCreateOptions({ tenantSlug: "FLOWID-2" })).toEqual({
      tenantSlug: "flowid-2",
    }));
  it("rejects unknown periods", () =>
    expect(() => subscriptionCreateOptions({ billingPeriod: "MANUAL" as never })).toThrow());
  it("checks tenants and other unactivated subscriptions", async () => {
    const tx = {
      tenant: { findUnique: vi.fn().mockResolvedValue(null) },
      tenantSubscription: { findFirst: vi.fn().mockResolvedValue({ id: "reserved" }) },
    };
    await expect(
      assertSubscriptionTenantSlugAvailable(tx as never, "goldtek"),
    ).rejects.toMatchObject({ status: 409 });
    expect(tx.tenantSubscription.findFirst).toHaveBeenCalledWith({
      where: {
        status: { not: "CANCELLED" },
        commercialSnapshot: { path: ["tenantSlug"], equals: "goldtek" },
      },
      select: { id: true },
    });
  });
  it("does not query availability for a legacy request", async () => {
    const tx = { tenant: { findUnique: vi.fn() }, tenantSubscription: { findFirst: vi.fn() } };
    await assertSubscriptionTenantSlugAvailable(tx as never);
    expect(tx.tenant.findUnique).not.toHaveBeenCalled();
    expect(tx.tenantSubscription.findFirst).not.toHaveBeenCalled();
  });
  it("rejects corrupt persisted identifiers instead of renaming a base", () =>
    expect(() => requestedSubscriptionTenantSlug({ tenantSlug: 42 })).toThrow());
});

import { PlatformService } from "./platform.service";
function creationFixture() {
  let row: (Prisma.TenantSubscriptionUncheckedCreateInput & { id: string }) | null = null;
  const tx = {
    $executeRaw: vi.fn().mockResolvedValue(1),
    $queryRaw: vi.fn().mockResolvedValue([{ id: "customer" }]),
    customer: {
      findFirst: vi.fn().mockResolvedValue({
        id: "customer",
        responsibleContactName: "Approved",
        email: "test@example.invalid",
      }),
    },
    customerCommercialProfile: {
      findUnique: vi.fn().mockResolvedValue({
        id: "profile",
        status: "ACTIVE",
        responsibleName: "Approved",
        responsibleEmail: "test@example.invalid",
      }),
    },
    tenant: { findUnique: vi.fn().mockResolvedValue(null) },
    tenantSubscription: {
      findUnique: vi.fn(async () => row),
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn(
        async ({ data }: { data: Prisma.TenantSubscriptionUncheckedCreateInput }) =>
          (row = { id: "new-subscription", ...data }),
      ),
    },
    subscriptionRevision: { create: vi.fn().mockResolvedValue({}) },
    subscriptionHistory: { create: vi.fn().mockResolvedValue({}) },
    platformAuditLog: { create: vi.fn().mockResolvedValue({}) },
  };
  const service = Object.create(PlatformService.prototype) as PlatformService;
  Object.defineProperty(service, "prisma", {
    value: { $transaction: async <T>(fn: (transaction: typeof tx) => Promise<T>) => fn(tx) },
  });
  Object.defineProperty(service, "unifiedClients", {
    value: { root: vi.fn().mockResolvedValue("root") },
  });
  Object.defineProperty(service, "activePlanOrThrow", {
    value: vi.fn().mockResolvedValue({ id: "plan", priceCents: 30000, limits: {}, features: {} }),
  });
  Object.defineProperty(service, "contractFields", {
    value: vi.fn().mockResolvedValue({
      commercialSnapshot: { name: "Sold", billingPeriod: "MONTHLY" },
      compositionSnapshot: [],
    }),
  });
  vi.spyOn(service, "settings").mockResolvedValue({ defaultSubscriptionPeriodDays: 30 } as never);
  return { service, tx };
}
it("persists explicit creation options with the revision and checks request reuse", async () => {
  const f = creationFixture(),
    actor = { userId: "user" } as never,
    input = {
      requestId: "request",
      planId: "plan",
      billingPeriod: "YEARLY",
      tenantSlug: "goldtek",
    } as const;
  const created = await f.service.createCustomerSubscription("customer", input, actor);
  expect(created.commercialSnapshot).toEqual({
    name: "Sold",
    billingPeriod: "YEARLY",
    tenantSlug: "goldtek",
  });
  expect(
    f.tx.subscriptionRevision.create.mock.calls[0][0].data.snapshot.commercialSnapshot,
  ).toEqual(created.commercialSnapshot);
  expect(f.tx.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(
    f.tx.tenant.findUnique.mock.invocationCallOrder[0],
  );
  await expect(
    f.service.createCustomerSubscription("customer", { ...input, tenantSlug: "another" }, actor),
  ).rejects.toMatchObject({ status: 409 });
  expect(f.tx.tenantSubscription.create).toHaveBeenCalledOnce();
});
it("does not create a subscription or revision when the base identifier is taken", async () => {
  const f = creationFixture();
  f.tx.tenant.findUnique.mockResolvedValue({ id: "taken" } as never);
  await expect(
    f.service.createCustomerSubscription(
      "customer",
      { requestId: "request", planId: "plan", tenantSlug: "goldtek" },
      { userId: "user" } as never,
    ),
  ).rejects.toMatchObject({ status: 409 });
  expect(f.tx.tenantSubscription.create).not.toHaveBeenCalled();
  expect(f.tx.subscriptionRevision.create).not.toHaveBeenCalled();
});
