import { describe, it, expect, vi } from "vitest";
import { FinancialLedgerService } from "./financial-ledger.service";
describe("financial party classifications", () => {
  function fixture(
    customer: { id: string; name?: string; isCustomer?: boolean; isSupplier?: boolean } | null,
  ) {
    const tx = {
      $queryRaw: vi.fn(),
      financialEntry: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockImplementation(({ data }) => ({ ...data, id: "entry" })),
      },
      customer: { findFirst: vi.fn().mockResolvedValue(customer) },
      financialCatalog: {
        findMany: vi.fn().mockResolvedValue([
          { id: "cat", kind: "CATEGORY", name: "Category", nature: null },
          { id: "cc", kind: "COST_CENTER", name: "Center" },
          { id: "pay", kind: "PAYMENT_METHOD", name: "Cash" },
        ]),
      },
      financialEntryHistory: { create: vi.fn() },
    };
    const service = new FinancialLedgerService(
      { $transaction: <T>(f: (transaction: typeof tx) => T) => f(tx) } as ConstructorParameters<
        typeof FinancialLedgerService
      >[0],
      {} as ConstructorParameters<typeof FinancialLedgerService>[1],
    );
    vi.spyOn(
      service as unknown as { owner: FinancialLedgerService["owner"] },
      "owner",
    ).mockResolvedValue("owner");
    const dto: Parameters<FinancialLedgerService["save"]>[1] = {
      requestId: "req",
      documentNumber: "DOC-123",
      customerId: "party",
      categoryId: "cat",
      costCenterId: "cc",
      paymentMethodId: "pay",
      issuedAt: "2026-11-16",
      dueAt: "2026-11-16",
      competence: "2026-11",
      recurring: false,
      subtotalCents: 100,
      discountCents: 0,
      interestCents: 0,
      fineCents: 0,
      status: "OPEN",
    };
    return { service, tx, dto };
  }
  it.each(["RECEIPT", "EXPENSE"])(
    "allows %s irrespective of customer/supplier flags",
    async (nature) => {
      const { service, tx, dto } = fixture({
        id: "party",
        name: "Party",
        isCustomer: false,
        isSupplier: false,
      });
      await expect(
        service.save(null, { ...dto, nature }, { userId: "actor" } as Parameters<
          typeof service.save
        >[2]),
      ).resolves.toMatchObject({ customerId: "party", nature });
      expect(tx.customer.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: "party", tenantId: "owner", archivedAt: null } }),
      );
      expect(tx.financialEntryHistory.create).toHaveBeenCalledTimes(1);
    },
  );
  it("rejects missing, archived or foreign parties returned outside the scoped query", async () => {
    const { service, tx, dto } = fixture(null);
    await expect(
      service.save(null, { ...dto, nature: "EXPENSE" }, { userId: "actor" } as Parameters<
        typeof service.save
      >[2]),
    ).rejects.toThrow("desta empresa");
    expect(tx.financialEntry.create).not.toHaveBeenCalled();
  });

  it("persists the business document independently from the technical identifier", async () => {
    const { service, tx, dto } = fixture({ id: "party", name: "Party" });
    const saved = await service.save(
      null,
      { ...dto, nature: "EXPENSE", documentNumber: "  DOC-123  " },
      { userId: "actor" } as Parameters<typeof service.save>[2],
    );
    expect(saved).toMatchObject({ id: "entry", documentNumber: "DOC-123" });
    expect(tx.financialEntry.create.mock.calls[0][0].data.documentNumber).toBe("DOC-123");
  });
  it("rejects an empty document without creating a financial entry", async () => {
    const { service, tx, dto } = fixture({ id: "party", name: "Party" });
    await expect(
      service.save(null, { ...dto, nature: "EXPENSE", documentNumber: "  " }, {
        userId: "actor",
      } as Parameters<typeof service.save>[2]),
    ).rejects.toThrow("Nº do Documento");
    expect(tx.financialEntry.create).not.toHaveBeenCalled();
  });
});
