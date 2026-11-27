import { describe, it, expect, vi } from "vitest";
import { PlatformService } from "./platform.service";
describe("released invoice edit", () => {
  function setup(status: string) {
    const existing = {
      id: "invoice",
      subscriptionId: "subscription",
      status,
      subtotalCents: 30000,
      discountCents: 0,
      totalCents: 30000,
      paidCents: 0,
      released: true,
      releasedAt: new Date("2026-11-16T12:00:00Z"),
      paidAt: null,
      dueAt: new Date("2026-12-01"),
    };
    const tx = {
      invoice: { update: vi.fn(async ({ data }) => ({ ...existing, ...data })) },
      tenantSubscription: { update: vi.fn() },
    };
    const db = {
      invoice: { findUnique: vi.fn(async () => existing) },
      $transaction: vi.fn(async (fn) => fn(tx)),
    };
    const audit = { record: vi.fn() };
    return {
      tx,
      service: new PlatformService(
        db as never,
        audit as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
      ),
    };
  }
  it("edits released invoice while preserving release date and subscription link", async () => {
    const { service, tx } = setup("RELEASED");
    const result = await service.updateInvoice("invoice", { notes: "Ajuste" }, {} as never);
    expect(result).toMatchObject({
      notes: "Ajuste",
      released: true,
      status: "RELEASED",
      subscriptionId: "subscription",
    });
    expect(result.releasedAt).toEqual(new Date("2026-11-16T12:00:00Z"));
    expect(tx.tenantSubscription.update).toHaveBeenCalledWith({
      where: { id: "subscription" },
      data: { status: "FINANCE_RELEASED" },
    });
  });
  it("still blocks canceled invoices without writing", async () => {
    const { service, tx } = setup("VOID");
    await expect(
      service.updateInvoice("invoice", { notes: "Ajuste" }, {} as never),
    ).rejects.toThrow("Fatura finalizada");
    expect(tx.invoice.update).not.toHaveBeenCalled();
  });
});
