import { describe, it, expect, vi } from "vitest";
import { readTableDictionaryCustomFields } from "./table-dictionary-fields";
describe("Root dictionary custom definition metadata", () => {
  it("selects only active definitions of the current Root tenant without values", async () => {
    const findMany = vi.fn().mockResolvedValue([
      { id: "one", label: "Código", variableKey: "codigo", table: "CUSTOMERS" },
      { id: "two", label: "Código", variableKey: "codigo", table: "CONTACTS" },
    ]);
    const rows = await readTableDictionaryCustomFields(
      { contactCustomField: { findMany } } as never,
      "root-tenant",
    );
    expect(findMany).toHaveBeenCalledWith({
      where: { tenantId: "root-tenant", archivedAt: null },
      orderBy: [{ table: "asc" }, { position: "asc" }, { label: "asc" }],
      select: {
        id: true,
        label: true,
        table: true,
        variableKey: true,
        type: true,
        required: true,
        mask: true,
        note: true,
        tabName: true,
        groupName: true,
        options: true,
        position: true,
      },
    });
    expect(rows.map((row) => row.qualifiedVariableKey)).toEqual([
      "cliente.codigo",
      "contato.codigo",
    ]);
    expect(findMany.mock.calls[0][0].select).not.toHaveProperty("values");
    expect(findMany.mock.calls[0][0].select).not.toHaveProperty("customerValues");
  });
});
