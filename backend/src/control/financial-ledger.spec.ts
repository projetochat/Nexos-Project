import { describe, it, expect, vi } from "vitest";
import { FinancialLedgerService } from "./financial-ledger.service";
import { financialTotal, financialFile } from "./financial-ledger.rules";
const owner = "11111111-1111-4111-8111-111111111111";
const current = { tenantId: owner, userId: "actor" } as Parameters<
  FinancialLedgerService["save"]
>[2];
function fixture() {
  const tx = {
    $queryRaw: vi.fn(),
    financialEntry: { findUnique: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
    customer: { findFirst: vi.fn() },
    financialCatalog: { findMany: vi.fn() },
    tenantSubscription: { findUnique: vi.fn().mockResolvedValue({ customerId: "customer" }) },
    financialEntryHistory: { create: vi.fn() },
    financialAttachment: { findUnique: vi.fn(), count: vi.fn(), create: vi.fn() },
  };
  const db = {
    $transaction: vi.fn(async <T>(f: (transaction: typeof tx) => Promise<T>) => f(tx)),
    financialEntry: { findMany: vi.fn() },
    financialAttachment: { findFirst: vi.fn() },
  };
  const service = new FinancialLedgerService(
    db as ConstructorParameters<typeof FinancialLedgerService>[0],
    { get: () => owner } as ConstructorParameters<typeof FinancialLedgerService>[1],
  );
  return { service, tx, db };
}
const dto = {
  documentNumber: "123",
  requestId: owner,
  nature: "RECEIPT",
  customerId: "customer",
  categoryId: "category",
  costCenterId: "center",
  paymentMethodId: "method",
  issuedAt: "2026-11-16",
  dueAt: "2026-11-23",
  competence: "2026-11",
  recurring: false,
  subtotalCents: 30000,
  discountCents: 10000,
  interestCents: 100,
  fineCents: 50,
  status: "OPEN",
};
describe("financial ledger integrity", () => {
  it("calculates exact cents and rejects fractional/negative/overflow and excessive discounts", () => {
    expect(financialTotal(dto)).toBe(20150);
    for (const bad of [
      { subtotalCents: 0 },
      { discountCents: 30001 },
      { interestCents: -1 },
      { fineCents: 0.1 },
      { subtotalCents: 2000000000, discountCents: 0, interestCents: 1 },
    ])
      expect(() => financialTotal({ ...dto, ...bad })).toThrow();
  });
  it("validates signatures and sanitizes attachment names", () => {
    const file = financialFile({
      name: "../x.pdf",
      mimeType: "application/pdf",
      base64: Buffer.from("%PDF-test").toString("base64"),
    });
    expect(file.name).toBe(".._x.pdf");
    expect(file.checksum).toHaveLength(64);
    expect(() =>
      financialFile({
        name: "x.pdf",
        mimeType: "application/pdf",
        base64: Buffer.from("<script>").toString("base64"),
      }),
    ).toThrow();
  });
  it("denies a different tenant before any ledger read", async () => {
    const { service, db } = fixture();
    await expect(service.list({ ...current, tenantId: "other" })).rejects.toThrow();
    expect(db.financialEntry.findMany).not.toHaveBeenCalled();
  });
  it("rejects changed content for an already committed request", async () => {
    const { service, tx } = fixture();
    tx.financialEntry.findUnique.mockResolvedValue({
      id: "saved",
      requestFingerprint: "different",
    });
    await expect(
      service.save(null, dto as Parameters<typeof service.save>[1], current),
    ).rejects.toThrow("outros dados");
    expect(tx.financialEntry.create).not.toHaveBeenCalled();
  });
  it("allows a valid receipt for a supplier-only counterpart while editing a released entry", async () => {
    const { service, tx } = fixture();
    tx.financialEntry.findFirst.mockResolvedValue({ id: "saved", revision: 1, status: "RELEASED" });
    tx.customer.findFirst.mockResolvedValue({
      id: "customer",
      name: "Supplier",
      isCustomer: false,
      isSupplier: true,
    });
    tx.financialCatalog.findMany.mockResolvedValue([
      { id: "category", kind: "CATEGORY", name: "Monthly" },
      { id: "center", kind: "COST_CENTER", name: "Center" },
      { id: "method", kind: "PAYMENT_METHOD", name: "PIX" },
    ]);
    tx.financialEntry.update.mockResolvedValue({ id: "saved" });
    await service.save(
      "saved",
      { ...dto, revision: 1 } as Parameters<typeof service.save>[1],
      current,
    );
    expect(tx.financialEntry.update).toHaveBeenCalledOnce();
    expect(tx.financialEntryHistory.create).toHaveBeenCalledOnce();
  });
  it("writes history in the same transaction and preserves subscription link when omitted", async () => {
    const { service, tx } = fixture();
    tx.financialEntry.findFirst.mockResolvedValue({
      id: "saved",
      revision: 1,
      status: "OPEN",
      subscriptionId: "sub",
    });
    tx.customer.findFirst.mockResolvedValue({ id: "customer", name: "Customer", isCustomer: true });
    tx.financialCatalog.findMany.mockResolvedValue([
      { id: "category", kind: "CATEGORY", name: "Monthly" },
      { id: "center", kind: "COST_CENTER", name: "Center" },
      { id: "method", kind: "PAYMENT_METHOD", name: "PIX" },
    ]);
    tx.financialEntry.update.mockResolvedValue({ id: "saved" });
    await service.save(
      "saved",
      { ...dto, revision: 1 } as Parameters<typeof service.save>[1],
      current,
    );
    expect(tx.financialEntry.update.mock.calls[0][0].data.subscriptionId).toBe("sub");
    expect(tx.financialEntryHistory.create).toHaveBeenCalledOnce();
  });
  it("retries attachment without duplicating committed content", async () => {
    const { service, tx } = fixture();
    tx.financialEntry.findFirst.mockResolvedValue({ id: "saved" });
    tx.financialAttachment.findUnique.mockResolvedValue({ id: "file" });
    const file = {
      name: "x.pdf",
      mimeType: "application/pdf",
      base64: Buffer.from("%PDF-test").toString("base64"),
    };
    expect(await service.attach("saved", file, current)).toEqual({ id: "file" });
    expect(tx.financialAttachment.create).not.toHaveBeenCalled();
  });
  it("scopes downloads by owner and entry, not file ID alone", async () => {
    const { service, db } = fixture();
    db.financialAttachment.findFirst.mockResolvedValue(null);
    await expect(service.attachment("entry", "file", current)).rejects.toThrow();
    expect(db.financialAttachment.findFirst).toHaveBeenCalledWith({
      where: { id: "file", entryId: "entry", ownerTenantId: owner },
    });
  });
});
