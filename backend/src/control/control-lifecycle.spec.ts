import { afterEach, describe, expect, it, vi } from "vitest";
import { PlatformService } from "../platform/platform.service";
import { CONTROL_FEATURE_KEYS, CONTROL_LIMIT_KEYS } from "./control-policy";
const actor = { userId: "actor", platformRole: "ADMIN" } as never;
function fixture(migrated: boolean) {
  const id = "tenant-a";
  const policy = {
    schemaVersion: 1,
    tenantId: id,
    revision: 1,
    mode: "legacy",
    composition: null,
    features: Object.fromEntries(CONTROL_FEATURE_KEYS.map((key) => [key, true])),
    limits: Object.fromEntries(CONTROL_LIMIT_KEYS.map((key) => [key, 20])),
    compatibility: { subscriptionId: null, planId: null, planCode: "CONTROL", status: "ACTIVE" },
  };
  const tenant = { id, slug: "tenant-a", status: "ACTIVE" };
  const tx = {
    $executeRaw: vi.fn(async () => 1),
    $queryRaw: vi.fn(async () => []),
    tenant: {
      findUnique: vi.fn(async () => tenant),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        ...tenant,
        ...data,
      })),
    },
    platformSetting: {
      findMany: vi.fn(async () =>
        migrated
          ? [
              { key: "tenant_control_policy:" + id, value: policy },
              { key: "tenant_control_migrated:" + id, value: { tenantId: id, revision: 1 } },
            ]
          : [],
      ),
    },
    platformAuditLog: { create: vi.fn() },
  };
  const prisma = {
    tenant: {
      findUnique: vi.fn(() => {
        throw new Error("Read outside lock");
      }),
      update: vi.fn(),
    },
    $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
  };
  const audit = {
    record: vi.fn(() => {
      throw new Error("Audit outside transaction");
    }),
  };
  const control = {
    transitionInTransaction: vi.fn(async () => ({ ...tenant, status: "SUSPENDED" })),
  };
  const service = new PlatformService(
    prisma as never,
    audit as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    undefined,
    undefined,
    control as never,
  );
  return { tx, prisma, control, service };
}
afterEach(() => vi.unstubAllEnvs());
describe("legacy lifecycle routing under the control lock", () => {
  it("locks before resolving authority and delegates migrated tenants in the same transaction", async () => {
    vi.stubEnv("TRIXUS_ROOT_TENANT_ID", "");
    const { service, tx, prisma, control } = fixture(true);
    await expect(
      service.suspendTenant("tenant-a", { reason: "Explicit suspension" }, actor),
    ).resolves.toMatchObject({ status: "SUSPENDED" });
    expect(tx.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(
      tx.tenant.findUnique.mock.invocationCallOrder[0],
    );
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      tx.platformSetting.findMany.mock.invocationCallOrder[0],
    );
    expect(control.transitionInTransaction).toHaveBeenCalledWith(
      tx,
      "tenant-a",
      expect.objectContaining({
        expectedStatus: "ACTIVE",
        status: "SUSPENDED",
        confirmSlug: "tenant-a",
      }),
      actor,
      "tenant.suspended",
      true,
    );
    expect(tx.tenant.update).not.toHaveBeenCalled();
    expect(prisma.tenant.update).not.toHaveBeenCalled();
  });
  it("preserves the legacy response and event while auditing within its transaction", async () => {
    const { service, tx, control } = fixture(false);
    await expect(
      service.suspendTenant("tenant-a", { reason: "Existing flow" }, actor),
    ).resolves.toMatchObject({
      id: "tenant-a",
      status: "SUSPENDED",
      suspensionReason: "Existing flow",
    });
    expect(tx.platformAuditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: "tenant.suspended",
        tenantId: "tenant-a",
        metadataJson: { reason: "Existing flow" },
      }),
    });
    expect(control.transitionInTransaction).not.toHaveBeenCalled();
  });
});
