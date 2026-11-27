import { ForbiddenException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import {
  coerceFeatures,
  mergeFeatureOverrides,
  PlanEntitlementService,
} from "./plan-entitlement.service";

const planFeatures = {
  chat: true,
  campaigns: true,
  tickets: true,
};

describe("PlanEntitlementService tenant overrides", () => {
  it("masks Campaigns when Chat is disabled and restores its saved setting when Chat returns", async () => {
    const record = subscription({ chat: false }, {});
    const prisma = { tenantSubscription: { findFirst: vi.fn().mockResolvedValue(record) } };
    const service = new PlanEntitlementService(prisma as never);
    expect((await service.getEntitlements("tenant-a")).features.campaigns).toBe(false);
    expect(record.featuresSnapshot.campaigns).toBe(true);
    record.tenant.featureOverrides = { chat: true };
    expect((await service.getEntitlements("tenant-a")).features.campaigns).toBe(true);
  });

  it("isolates module and limit overrides by tenant without changing the plan snapshot", async () => {
    const subscriptions = {
      "tenant-a": subscription({ campaigns: false }, { maxContacts: 25 }),
      "tenant-b": subscription({ tickets: false }, { maxContacts: 50 }),
    };
    const prisma = {
      tenantSubscription: {
        findFirst: vi.fn(
          ({ where }) => subscriptions[where.tenantId as keyof typeof subscriptions],
        ),
      },
    };
    const service = new PlanEntitlementService(prisma as never);

    await expect(service.getEntitlements("tenant-a")).resolves.toMatchObject({
      features: { chat: true, campaigns: true, tickets: true },
      limits: { maxContacts: 25 },
    });
    await expect(service.getEntitlements("tenant-b")).resolves.toMatchObject({
      features: { chat: true, campaigns: true, tickets: false },
      limits: { maxContacts: 50 },
    });
    expect(planFeatures).toEqual({ chat: true, campaigns: true, tickets: true });
  });

  it("respects an explicit persisted Chat override", async () => {
    const prisma = {
      tenantSubscription: {
        findFirst: vi.fn().mockResolvedValue(subscription({ chat: false }, {})),
      },
    };
    const service = new PlanEntitlementService(prisma as never);

    await expect(service.getEntitlements("tenant-a")).resolves.toMatchObject({
      features: { chat: false },
    });
  });

  it("inherits the plan Chat value while preserving legacy defaults and ignoring non-booleans", () => {
    expect(coerceFeatures({}).chat).toBe(true);
    const disabledBase = coerceFeatures({ chat: false });
    expect(mergeFeatureOverrides(disabledBase, {}).chat).toBe(false);
    expect(mergeFeatureOverrides(disabledBase, { chat: "true" }).chat).toBe(false);
    expect(mergeFeatureOverrides(disabledBase, { chat: true }).chat).toBe(true);
    expect(disabledBase.chat).toBe(false);
  });

  it("denies a disabled module even when the plan snapshot enables it", async () => {
    const prisma = {
      tenant: {
        findUnique: vi.fn().mockResolvedValue({ status: "ACTIVE", authRevokedAt: null }),
      },
      tenantSubscription: {
        findFirst: vi.fn().mockResolvedValue(subscription({ tickets: false }, {})),
      },
    };
    const service = new PlanEntitlementService(prisma as never);

    await expect(service.assertFeature("tenant-a", "tickets")).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(service.assertFeature("tenant-a", "campaigns")).resolves.toBeUndefined();
  });
});

function subscription(featureOverrides: Record<string, boolean>, limitOverrides: object) {
  return {
    id: "subscription-1",
    planId: "plan-1",
    status: "ACTIVE",
    limitsSnapshot: { maxUsers: 3, maxConnections: 1, maxContacts: 1000 },
    featuresSnapshot: { ...planFeatures },
    plan: { code: "base" },
    tenant: {
      maxUsers: null,
      maxConnections: null,
      featureOverrides,
      limitOverrides,
    },
  };
}
