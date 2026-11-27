import { describe, it, expect, vi } from "vitest";
import { FinancialLedgerService } from "./financial-ledger.service";
describe("financial catalog edits", () => {
  function fixture() {
    const row = { id: "category", kind: "CATEGORY", name: "Aluguel", nature: null };
    const db = {
      financialCatalog: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findFirstOrThrow: vi.fn().mockResolvedValue(row),
      },
    };
    const service = new FinancialLedgerService(
      db as ConstructorParameters<typeof FinancialLedgerService>[0],
      {} as ConstructorParameters<typeof FinancialLedgerService>[1],
    );
    vi.spyOn(
      service as unknown as { owner: FinancialLedgerService["owner"] },
      "owner",
    ).mockResolvedValue("root");
    return { service, db, row };
  }
  it("edits in place under the owner and clears nature for both without rewriting entries", async () => {
    const { service, db, row } = fixture();
    expect(
      await service.updateCatalog(
        "category",
        { kind: "CATEGORY", name: " Aluguel " },
        {} as Parameters<typeof service.updateCatalog>[2],
      ),
    ).toBe(row);
    expect(db.financialCatalog.updateMany).toHaveBeenCalledWith({
      where: { id: "category", ownerTenantId: "root", kind: "CATEGORY", active: true },
      data: { name: "Aluguel", nature: null },
    });
  });
  it("rejects missing or foreign records and duplicate names", async () => {
    const { service, db } = fixture();
    db.financialCatalog.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(
      service.updateCatalog(
        "foreign",
        { kind: "CATEGORY", name: "Name" },
        {} as Parameters<typeof service.updateCatalog>[2],
      ),
    ).rejects.toThrow("não encontrado");
    expect(db.financialCatalog.findFirstOrThrow).not.toHaveBeenCalled();
    db.financialCatalog.updateMany.mockRejectedValueOnce({ code: "P2002" });
    await expect(
      service.updateCatalog(
        "category",
        { kind: "CATEGORY", name: "Duplicate" },
        {} as Parameters<typeof service.updateCatalog>[2],
      ),
    ).rejects.toThrow("Já existe");
  });
});
