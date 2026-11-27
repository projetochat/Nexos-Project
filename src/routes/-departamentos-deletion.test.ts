import { expectSourceContains } from "@/lib/testing/source-code-contract";
import { readUiContractSource as readFileSync } from "@/lib/testing/read-ui-contract-source";
import { describe, expect, it } from "vitest";

const read = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");

describe("department physical deletion UI contract", () => {
  it("keeps deactivation separate and exposes explicit irreversible deletion", () => {
    const source = read("./departamentos.tsx");

    expectSourceContains(source, "departmentDeactivationPreview");
    expectSourceContains(source, "deactivateDepartment");
    expectSourceContains(source, "ariaLabel={`Excluir departamento ${d.name}`}");
    expectSourceContains(source, "<DeletionConfirmDialog");
    expectSourceContains(source, "departmentDeletionPreview");
    expectSourceContains(source, "deleteDepartment(deleting.id, snapshotToken, signal)");
  });

  it("renders preserved tickets without a department and requires one before saving", () => {
    const source = read("./chamados.tsx");

    expectSourceContains(source, 'ticket.department?.name ?? "Sem departamento"');
    expectSourceContains(source, 'item.department?.name ?? "Sem departamento"');
    expectSourceContains(source, "const missingFields = ticketRequiredFields({");
    expectSourceContains(source, "departmentId,");
    expectSourceContains(source, "const pendingFields = missingFields.map((field) => field.label)");
    const validation = read("../lib/ticket-required-fields.ts");
    expectSourceContains(validation, 'key: "departmentId", label: "Departamento responsável"');
    expectSourceContains(source, "showRequiredFieldsToast(pendingFields)");
  });
});
