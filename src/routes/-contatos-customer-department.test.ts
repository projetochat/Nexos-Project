import { expectSourceContains } from "@/lib/testing/source-code-contract";
import { readUiContractSource as readFileSync } from "@/lib/testing/read-ui-contract-source";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("./contatos.tsx", import.meta.url), "utf8");

describe("unificação do departamento do contato com o cliente", () => {
  it("keeps one contact department field and requires a selected company", () => {
    expect(source.match(/<Field label="Departamento">/g)).toHaveLength(1);
    expectSourceContains(source, '<Field label="Departamento do Cliente">', false);
    expectSourceContains(source, "disabled={!customerId || customerDepartments.isLoading}");
    expectSourceContains(source, '"Selecione uma empresa primeiro"');
    expectSourceContains(
      source,
      "configuredContactFilters.fields.map((field)=>(<ContactListFilter",
    );
    expectSourceContains(source, 'setDepartamentoFilter("")');
  });

  it("clears dependent links whenever the company changes", () => {
    expectSourceContains(source, 'setCustomerBranchId("")');
    expectSourceContains(source, 'setCustomerDepartmentId("")');
  });

  it("uses customer departments in bulk update and import", () => {
    expectSourceContains(source, 'customerDepartmentId: bulkMode === "department"');
    expectSourceContains(source, "crmApi.createCustomerDepartment(customer.id");
    expectSourceContains(source, "customerDepartmentId: department?.id ?? null");
    expectSourceContains(source, "Empresa obrigatória para o departamento");
    expect(source).toMatch(/contactFilters:\s*configuredContactFilters.serialized/);
    expectSourceContains(source, "trixus.contacts.filters.v2.");
    expectSourceContains(source, "crmApi.createContactDepartment({ name: cleanName })", false);
  });
});
