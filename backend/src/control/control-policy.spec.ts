import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CONTROL_FEATURE_KEYS,
  CONTROL_LIMIT_KEYS,
  CONTROL_MIGRATION_PREFIX,
  CONTROL_POLICY_PREFIX,
  readControlPolicy,
  validateControlPolicy,
  type ControlPolicy,
} from "./control-policy";
import { PlanEntitlementService } from "../platform/plan-entitlement.service";
import { moduleAwarePermissions } from "../auth/effective-permissions";
import { assertProductConnectionUse } from "../platform/product-connection-license.service";

export function policyFixture(tenantId = "tenant-a"): ControlPolicy {
  return {
    schemaVersion: 1,
    tenantId,
    revision: 1,
    mode: "legacy",
    composition: null,
    features: Object.fromEntries(
      CONTROL_FEATURE_KEYS.map((key) => [key, key !== "chat"]),
    ) as ControlPolicy["features"],
    limits: Object.fromEntries(
      CONTROL_LIMIT_KEYS.map((key) => [key, 10]),
    ) as ControlPolicy["limits"],
    compatibility: { subscriptionId: null, planId: null, planCode: "CONTROL", status: "ACTIVE" },
  };
}

function fixture(policy = policyFixture()) {
  const rows = [
    { key: CONTROL_POLICY_PREFIX + policy.tenantId, value: policy },
    {
      key: CONTROL_MIGRATION_PREFIX + policy.tenantId,
      value: { tenantId: policy.tenantId, revision: policy.revision },
    },
  ];
  return {
    platformSetting: { findMany: vi.fn(async () => rows) },
    tenant: {
      findUnique: vi.fn(async () => ({
        maxUsers: null,
        maxConnections: null,
        featureOverrides: {},
        limitOverrides: {},
      })),
    },
    tenantSubscription: {
      findFirst: vi.fn(() => {
        throw new Error("Commercial dependency must not be read");
      }),
    },
  };
}
afterEach(() => vi.unstubAllEnvs());

describe("independent tenant control policy", () => {
  it("keeps persisted authority when activation is disabled", async () => {
    vi.stubEnv("TRIXUS_CONTROL_ENTITLEMENTS_ENABLED", "false");
    const db = fixture();
    expect((await readControlPolicy(db, "tenant-a"))?.revision).toBe(1);
    expect(
      (await new PlanEntitlementService(db as never).getEntitlements("tenant-a")).features
        .subscriptions,
    ).toBe(true);
    expect(db.tenantSubscription.findFirst).not.toHaveBeenCalled();
  });
  it("does not fall back when persisted storage fails with activation disabled", async () => {
    vi.stubEnv("TRIXUS_CONTROL_ENTITLEMENTS_ENABLED", "false");
    const db = fixture();
    db.platformSetting.findMany.mockRejectedValue(new Error("storage unavailable"));
    await expect(readControlPolicy(db, "tenant-a")).rejects.toThrow("storage unavailable");
    expect(db.tenantSubscription.findFirst).not.toHaveBeenCalled();
  });
  it("permits legacy adapter only for an explicitly not-migrated tenant", async () => {
    vi.stubEnv("TRIXUS_CONTROL_ENTITLEMENTS_ENABLED", "true");
    expect(
      await readControlPolicy({ platformSetting: { findMany: async () => [] } }, "tenant-a"),
    ).toBeNull();
  });
  it.each(["policy", "marker"])(
    "denies a migrated/orphan tenant when %s is missing",
    async (missing) => {
      vi.stubEnv("TRIXUS_CONTROL_ENTITLEMENTS_ENABLED", "true");
      const db = fixture();
      const rows = await db.platformSetting.findMany();
      db.platformSetting.findMany.mockResolvedValue(
        rows.filter((row) =>
          missing === "policy"
            ? row.key.startsWith(CONTROL_MIGRATION_PREFIX)
            : row.key.startsWith(CONTROL_POLICY_PREFIX),
        ),
      );
      await expect(readControlPolicy(db, "tenant-a")).rejects.toMatchObject({
        response: { code: "CONTROL_ENTITLEMENTS_INVALID" },
      });
    },
  );
  it("rejects cross-tenant and stale marker payloads", async () => {
    vi.stubEnv("TRIXUS_CONTROL_ENTITLEMENTS_ENABLED", "true");
    const db = fixture();
    const rows = await db.platformSetting.findMany();
    (rows[1].value as { revision: number }).revision = 2;
    await expect(readControlPolicy(db, "tenant-a")).rejects.toThrow();
    expect(() => validateControlPolicy(policyFixture("tenant-b"), "tenant-a")).toThrow();
  });
  it("resolves operational limits without a commercial subscription", async () => {
    vi.stubEnv("TRIXUS_CONTROL_ENTITLEMENTS_ENABLED", "true");
    const db = fixture();
    const result = await new PlanEntitlementService(db as never).getEntitlements("tenant-a");
    expect(result.features.chat).toBe(false);
    expect(result.features.subscriptions).toBe(true);
    expect(result.limits.maxUsers).toBe(10);
    expect(db.tenantSubscription.findFirst).not.toHaveBeenCalled();
  });
  it("revalidates role permissions without commercial reads", async () => {
    vi.stubEnv("TRIXUS_CONTROL_ENTITLEMENTS_ENABLED", "true");
    const db = fixture();
    const result = await moduleAwarePermissions(
      db as never,
      "tenant-a",
      {},
      {
        key: "custom",
        permissions: [{ permissionId: "messages.send" }, { permissionId: "tickets.read" }],
      },
    );
    expect(result).toEqual(["tickets.read"]);
    expect(db.tenantSubscription.findFirst).not.toHaveBeenCalled();
  });
  it.each([true, false])(
    "preserves subscriptions permissions only when enabled: %s",
    async (enabled) => {
      vi.stubEnv("TRIXUS_CONTROL_ENTITLEMENTS_ENABLED", "true");
      const policy = policyFixture();
      policy.features.subscriptions = enabled;
      const db = fixture(policy);
      for (const key of ["custom", "tenant_admin"]) {
        const result = await moduleAwarePermissions(
          db as never,
          "tenant-a",
          {},
          { key, permissions: [{ permissionId: "subscriptions.products.read" }] },
        );
        expect(result.includes("subscriptions.products.read")).toBe(enabled);
      }
    },
  );
  it("enforces deny-all allocation rather than converting empty composition into legacy", async () => {
    vi.stubEnv("TRIXUS_CONTROL_ENTITLEMENTS_ENABLED", "true");
    const policy = policyFixture();
    policy.mode = "product_allocations";
    policy.composition = [];
    const db = fixture(policy);
    await expect(
      assertProductConnectionUse(db as never, "tenant-a", "connection", "chat"),
    ).rejects.toMatchObject({ response: { code: "PRODUCT_CONNECTION_NOT_LICENSED" } });
    expect(db.tenantSubscription.findFirst).not.toHaveBeenCalled();
  });
  it("rejects invalid quotas and missing feature values instead of defaulting permissively", () => {
    for (const value of [-1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
      const policy = policyFixture();
      policy.limits.maxUsers = value;
      expect(() => validateControlPolicy(policy, "tenant-a")).toThrow();
    }
    const policy = policyFixture();
    delete (policy.features as Partial<ControlPolicy["features"]>).chat;
    expect(() => validateControlPolicy(policy, "tenant-a")).toThrow();
  });
  it("derives all root modules without granting unassigned permissions or changing stored policy", async () => {
    vi.stubEnv("TRIXUS_CONTROL_ENTITLEMENTS_ENABLED", "true");
    vi.stubEnv("TRIXUS_ROOT_TENANT_ID", "");
    const id = "11111111-1111-4111-8111-111111111111";
    const policy = policyFixture(id);
    policy.mode = "product_allocations";
    policy.composition = [];
    const db = fixture(policy);
    const rows = await db.platformSetting.findMany();
    db.platformSetting.findMany.mockResolvedValue([
      ...rows,
      { key: "root_tenant_registry", value: { tenantId: id } } as never,
    ]);
    const effective = await readControlPolicy(db, id);
    expect(effective?.rootAvailability).toBe(true);
    expect(effective?.composition).toBeNull();
    expect(Object.values(effective!.features).every(Boolean)).toBe(true);
    expect(effective?.sourcePolicy?.features.chat).toBe(false);
    db.tenant.findUnique.mockResolvedValue({
      maxUsers: null,
      maxConnections: null,
      featureOverrides: { chat: false } as never,
      limitOverrides: {},
    });
    expect((await new PlanEntitlementService(db as never).getEntitlements(id)).features.chat).toBe(
      true,
    );
    expect(
      await moduleAwarePermissions(
        db as never,
        id,
        { chat: false },
        { key: "custom", permissions: [{ permissionId: "messages.send" }] },
      ),
    ).toEqual(["messages.send"]);
    expect(policy.features.chat).toBe(false);
    expect(policy.composition).toEqual([]);
    expect(db.tenantSubscription.findFirst).not.toHaveBeenCalled();
  });
  it("does not accept derived root authority embedded in persisted data", () => {
    expect(() =>
      validateControlPolicy({ ...policyFixture(), rootAvailability: true }, "tenant-a"),
    ).toThrow();
  });
});
