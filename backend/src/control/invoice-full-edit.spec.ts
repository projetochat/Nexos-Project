import { describe, it, expect, vi } from "vitest";
import { FinancialLedgerService } from "./financial-ledger.service";
const dto: Parameters<FinancialLedgerService["save"]>[1] = {
  documentNumber: "DOC-1",
  requestId: "req",
  nature: "EXPENSE",
  customerId: "customer",
  categoryId: "cat",
  costCenterId: "cc",
  paymentMethodId: "pm",
  issuedAt: "2026-11-16",
  dueAt: "2026-11-23",
  competence: "2026-11",
  recurring: true,
  subtotalCents: 10000,
  discountCents: 1000,
  interestCents: 200,
  fineCents: 300,
  status: "RELEASED",
  notes: "Edit",
  revision: 1,
  subscriptionId: "sub",
};
function setup() {
  const tx = {
    $queryRaw: vi.fn(),
    invoice: {
      findUnique: vi.fn(async () => ({
        id: "inv",
        subscriptionId: "sub",
        paidCents: 0,
        financialDetails: null,
      })),
      update: vi.fn(async ({ data }) => ({ id: "inv", subscriptionId: "sub", ...data })),
    },
    customer: { findFirst: vi.fn(async () => ({ id: "customer", name: "Customer" })) },
    financialCatalog: {
      findMany: vi.fn(async () => [
        { id: "cat", kind: "CATEGORY", nature: "EXPENSE", name: "Nature" },
        { id: "cc", kind: "COST_CENTER", name: "Center" },
        { id: "pm", kind: "PAYMENT_METHOD", name: "PIX" },
      ]),
    },
    invoiceFinancialHistory: { create: vi.fn() },
    tenantSubscription: { update: vi.fn() },
  };
  const service = new FinancialLedgerService(
    {
      $transaction: async <T>(f: (transaction: typeof tx) => Promise<T>) => f(tx),
    } as ConstructorParameters<typeof FinancialLedgerService>[0],
    {} as ConstructorParameters<typeof FinancialLedgerService>[1],
  );
  vi.spyOn(
    service as unknown as { owner: FinancialLedgerService["owner"] },
    "owner",
  ).mockResolvedValue("root");
  return { service, tx };
}
describe("Full invoice editing", () => {
  it("persists all financial fields and history without changing subscription state", async () => {
    const { service, tx } = setup();
    const result = await service.saveInvoice("inv", dto, { userId: "admin" } as Parameters<
      typeof service.saveInvoice
    >[2]);
    expect(result.totalCents).toBe(9500);
    expect(result.financialDetails).toMatchObject({
      documentNumber: "DOC-1",
      nature: "EXPENSE",
      customerId: "customer",
      categoryId: "cat",
      costCenterId: "cc",
      paymentMethodId: "pm",
      interestCents: 200,
      fineCents: 300,
      recurring: true,
      revision: 2,
    });
    expect(tx.invoiceFinancialHistory.create).toHaveBeenCalledOnce();
    expect(tx.tenantSubscription.update).not.toHaveBeenCalled();
    expect(tx.customer.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ tenantId: "root" }) }),
    );
  });
  it("rejects catalog from another owner before writing", async () => {
    const { service, tx } = setup();
    tx.financialCatalog.findMany.mockResolvedValue([]);
    await expect(
      service.saveInvoice("inv", dto, {} as Parameters<typeof service.saveInvoice>[2]),
    ).rejects.toThrow("Confira");
    expect(tx.invoice.update).not.toHaveBeenCalled();
  });
  it("rejects stale revision and replacement subscription", async () => {
    const { service, tx } = setup();
    await expect(
      service.saveInvoice(
        "inv",
        { ...dto, revision: 4 },
        {} as Parameters<typeof service.saveInvoice>[2],
      ),
    ).rejects.toThrow("Reabra");
    await expect(
      service.saveInvoice(
        "inv",
        { ...dto, subscriptionId: "other" },
        {} as Parameters<typeof service.saveInvoice>[2],
      ),
    ).rejects.toThrow("vínculo técnico");
    expect(tx.invoice.update).not.toHaveBeenCalled();
  });
  it("propagates history failure so transaction cannot commit without its history", async () => {
    const { service, tx } = setup();
    tx.invoiceFinancialHistory.create.mockRejectedValue(new Error("history failed"));
    await expect(
      service.saveInvoice("inv", dto, {} as Parameters<typeof service.saveInvoice>[2]),
    ).rejects.toThrow("history failed");
  });
});
