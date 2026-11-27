import { describe, it, expect, vi } from "vitest";
import { FinancialLedgerService } from "./financial-ledger.service";
const owner = "11111111-1111-4111-8111-111111111111",
  actor = { tenantId: owner, userId: "actor" } as Parameters<FinancialLedgerService["save"]>[2];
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
  subtotalCents: 10000,
  discountCents: 0,
  interestCents: 0,
  fineCents: 0,
  status: "OPEN",
} as Parameters<FinancialLedgerService["save"]>[1];
function setup() {
  const tx = {
    $queryRaw: vi.fn(),
    financialEntry: { findUnique: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
    customer: {
      findFirst: vi.fn().mockResolvedValue({
        id: "customer",
        name: "Customer",
        isCustomer: true,
        isSupplier: true,
      }),
    },
    financialCatalog: {
      findMany: vi.fn().mockResolvedValue([
        { id: "category", kind: "CATEGORY", name: "Category" },
        { id: "center", kind: "COST_CENTER", name: "Center" },
        { id: "method", kind: "PAYMENT_METHOD", name: "Method" },
      ]),
    },
    tenantSubscription: { findUnique: vi.fn().mockResolvedValue({ customerId: "customer" }) },
    financialEntryHistory: { create: vi.fn() },
    financialAttachment: {
      findUnique: vi.fn(),
      count: vi.fn().mockResolvedValue(10),
      create: vi.fn(),
    },
  };
  const db = { $transaction: vi.fn(async <T>(f: (transaction: typeof tx) => Promise<T>) => f(tx)) };
  return {
    service: new FinancialLedgerService(
      db as ConstructorParameters<typeof FinancialLedgerService>[0],
      { get: () => owner } as ConstructorParameters<typeof FinancialLedgerService>[1],
    ),
    tx,
  };
}
describe("independent ledger edge review", () => {
  it("identical create retry returns one committed entry without new history", async () => {
    const { service, tx } = setup();
    tx.financialEntry.create.mockImplementation(
      async ({ data }: { data: Record<string, string | number | boolean | null> }) => ({
        id: "saved",
        ...data,
      }),
    );
    const first = await service.save(null, dto, actor);
    tx.financialEntry.findUnique.mockResolvedValue(first);
    expect(await service.save(null, dto, actor)).toEqual(first);
    expect(tx.financialEntry.create).toHaveBeenCalledOnce();
    expect(tx.financialEntryHistory.create).toHaveBeenCalledOnce();
  });
  it("validates retained subscription against a changed counterpart", async () => {
    const { service, tx } = setup();
    tx.financialEntry.findFirst.mockResolvedValue({
      id: "saved",
      revision: 1,
      status: "OPEN",
      subscriptionId: "sub",
    });
    tx.tenantSubscription.findUnique.mockResolvedValue({ customerId: "another" });
    await expect(service.save("saved", { ...dto, revision: 1 }, actor)).rejects.toThrow(
      "incompatível",
    );
    expect(tx.financialEntry.update).not.toHaveBeenCalled();
  });
  it("cannot change a subscription receipt to expense while retaining subscription", async () => {
    const { service, tx } = setup();
    tx.financialEntry.findFirst.mockResolvedValue({
      id: "saved",
      revision: 1,
      status: "OPEN",
      subscriptionId: "sub",
    });
    await expect(
      service.save("saved", { ...dto, nature: "EXPENSE", revision: 1 }, actor),
    ).rejects.toThrow("incompatível");
    expect(tx.financialEntry.update).not.toHaveBeenCalled();
  });
  it("attachment retry succeeds at the file limit without writing another attachment", async () => {
    const { service, tx } = setup();
    tx.financialEntry.findFirst.mockResolvedValue({ id: "saved" });
    tx.financialAttachment.findUnique.mockResolvedValue({ id: "already-saved" });
    expect(
      await service.attach(
        "saved",
        {
          name: "x.pdf",
          mimeType: "application/pdf",
          base64: Buffer.from("%PDF-test").toString("base64"),
        },
        actor,
      ),
    ).toEqual({ id: "already-saved" });
    expect(tx.financialAttachment.create).not.toHaveBeenCalled();
    expect(tx.financialEntryHistory.create).not.toHaveBeenCalled();
  });
  for (const status of ["PAID", "RELEASED"]) {
    it(`allows editing ${status} entries with the current revision`, async () => {
      const { service, tx } = setup();
      tx.financialEntry.findFirst.mockResolvedValue({ id: "saved", revision: 1, status });
      tx.financialEntry.update.mockImplementation(
        async ({ data }: { data: Record<string, string | number | boolean | null> }) => ({
          id: "saved",
          ...data,
        }),
      );
      await service.save("saved", { ...dto, revision: 1 }, actor);
      expect(tx.financialEntry.update).toHaveBeenCalledOnce();
    });
    it(`blocks deleting ${status} entries without changing data or history`, async () => {
      const { service, tx } = setup();
      tx.financialEntry.findFirst.mockResolvedValue({ id: "saved", revision: 1, status });
      await expect(service.remove("saved", actor)).rejects.toThrow("Não é permitido excluir");
      expect(tx.financialEntry.update).not.toHaveBeenCalled();
      expect(tx.financialEntryHistory.create).not.toHaveBeenCalled();
    });
  }

  it("allows deleting pending subscription-linked entries and keeps history", async () => {
    const { service, tx } = setup();
    tx.financialEntry.findFirst.mockResolvedValue({
      id: "saved",
      status: "OPEN",
      subscriptionId: "sub",
    });
    tx.financialEntry.update.mockResolvedValue({
      id: "saved",
      status: "VOID",
      subscriptionId: "sub",
    });
    await expect(service.remove("saved", actor)).resolves.toEqual({ id: "saved", cancelled: true });
    expect(tx.financialEntryHistory.create).toHaveBeenCalledOnce();
  });
  it("allows deleting pending entries without a subscription and preserves history", async () => {
    const { service, tx } = setup();
    tx.financialEntry.findFirst.mockResolvedValue({
      id: "saved",
      status: "OPEN",
      subscriptionId: null,
    });
    tx.financialEntry.update.mockResolvedValue({ id: "saved", status: "VOID" });
    await service.remove("saved", actor);
    expect(tx.financialEntry.update).toHaveBeenCalledOnce();
    expect(tx.financialEntryHistory.create).toHaveBeenCalledOnce();
  });
});
