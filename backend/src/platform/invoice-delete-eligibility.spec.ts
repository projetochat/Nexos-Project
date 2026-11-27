import { describe, expect, it, vi } from "vitest";
import { PlatformService } from "./platform.service";
function setup(values: Record<string, unknown> = {}) {
  const row = {
    id: "invoice",
    subscriptionId: "subscription",
    tenantId: "tenant",
    released: false,
    releasedAt: null,
    paidAt: null,
    paidCents: 0,
    status: "OPEN",
    ...values,
  };
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    invoice: {
      findUnique: vi.fn().mockResolvedValue(row),
      delete: vi.fn().mockResolvedValue(row),
      count: vi.fn().mockResolvedValue(0),
    },
    platformAuditLog: { create: vi.fn().mockResolvedValue({}) },
    tenantSubscription: { update: vi.fn().mockResolvedValue({}) },
  };
  const service = Object.create(PlatformService.prototype);
  service.prisma = {
    $transaction: async <T>(fn: (transaction: typeof tx) => Promise<T>) => fn(tx),
  };
  return { service, tx };
}
describe("invoice deletion eligibility", () => {
  it.each([
    { released: true },
    { releasedAt: new Date() },
    { paidAt: new Date() },
    { paidCents: 1 },
    { status: "PAID" },
  ])(
    "preserves paid or released finance regardless of current displayed status",
    async (values) => {
      const f = setup(values);
      await expect(f.service.deleteInvoice("invoice", { userId: "actor" })).rejects.toMatchObject({
        status: 409,
      });
      expect(f.tx.invoice.delete).not.toHaveBeenCalled();
    },
  );
  it("allows an unpaid unreleased subscription invoice and audits first", async () => {
    const f = setup();
    await expect(f.service.deleteInvoice("invoice", { userId: "actor" })).resolves.toEqual({
      id: "invoice",
      deleted: true,
    });
    expect(f.tx.platformAuditLog.create.mock.invocationCallOrder[0]).toBeLessThan(
      f.tx.invoice.delete.mock.invocationCallOrder[0],
    );
    expect(f.tx.tenantSubscription.update).toHaveBeenCalledWith({
      where: { id: "subscription" },
      data: { status: "REGISTERING" },
    });
  });
  it("does not delete if the audit cannot be recorded", async () => {
    const f = setup();
    f.tx.platformAuditLog.create.mockRejectedValue(new Error("audit unavailable"));
    await expect(f.service.deleteInvoice("invoice", { userId: "actor" })).rejects.toThrow(
      "audit unavailable",
    );
    expect(f.tx.invoice.delete).not.toHaveBeenCalled();
  });
});
