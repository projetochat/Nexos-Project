import { describe, it, expect, vi } from "vitest";
import { PlatformService } from "./platform.service";
function setup(
  overrides: Partial<{
    tenantId: string | null;
    _count: { invoices: number; financialEntries: number };
  }> = {},
) {
  const row = {
    id: "sub",
    tenantId: null,
    history: [],
    revisions: [],
    _count: { invoices: 0, financialEntries: 0 },
    ...overrides,
  };
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    tenantSubscription: {
      findUnique: vi.fn().mockResolvedValue(row),
      delete: vi.fn().mockResolvedValue(row),
    },
    subscriptionRevision: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
    platformAuditLog: { create: vi.fn().mockResolvedValue({}) },
  };
  const service = Object.create(PlatformService.prototype);
  service.prisma = {
    $transaction: async <T>(fn: (transaction: typeof tx) => Promise<T>) => fn(tx),
  };
  return { service, tx };
}
describe("subscription deletion", () => {
  it.each([
    { tenantId: "tenant" },
    { _count: { invoices: 1, financialEntries: 0 } },
    { _count: { invoices: 0, financialEntries: 1 } },
  ])("blocks linked records", async (links) => {
    const f = setup(links);
    await expect(
      f.service.deleteSubscription("sub", { userId: "u", platformRole: "USER" }),
    ).rejects.toMatchObject({ status: 409 });
    expect(f.tx.tenantSubscription.delete).not.toHaveBeenCalled();
  });
  it("audits before deleting unlinked subscription and revisions", async () => {
    const f = setup();
    await expect(
      f.service.deleteSubscription("sub", { userId: "u", platformRole: "USER" }),
    ).resolves.toEqual({ id: "sub", deleted: true });
    expect(f.tx.platformAuditLog.create.mock.invocationCallOrder[0]).toBeLessThan(
      f.tx.tenantSubscription.delete.mock.invocationCallOrder[0],
    );
  });
  it("does not delete when audit fails", async () => {
    const f = setup();
    f.tx.platformAuditLog.create.mockRejectedValue(new Error("audit"));
    await expect(f.service.deleteSubscription("sub", { userId: "u" })).rejects.toThrow("audit");
    expect(f.tx.subscriptionRevision.deleteMany).not.toHaveBeenCalled();
    expect(f.tx.tenantSubscription.delete).not.toHaveBeenCalled();
  });
});
