import { readUiContractSource as readFileSync } from "@/lib/testing/read-ui-contract-source";
import { describe, expect, it } from "vitest";

describe("permissões de etiquetas em contatos", () => {
  it("usa contacts.update para atribuir etiquetas e chat.tags.create para criar o cadastro", () => {
    const permissions = readFileSync(new URL("../lib/perms.ts", import.meta.url), "utf8");
    const inbox = readFileSync(new URL("./inbox.$conversationId.tsx", import.meta.url), "utf8");

    expect(permissions).toContain('pode_usar_etiquetas: has("contacts.update")');
    expect(permissions).toContain('pode_criar_etiquetas: has("chat.tags.create")');
    expect(inbox).toContain("canCreateCatalog={perms.pode_criar_etiquetas}");
    expect(inbox).not.toContain("canManageCatalog={perms.pode_editar_etiquetas}");
  });

  it("mantém atribuição de etiquetas sem o atalho de nova etiqueta", () => {
    const contacts = readFileSync(new URL("./contatos.tsx", import.meta.url), "utf8");

    expect(contacts).toContain('permissions?.includes("chat.tags.create")');
    expect(contacts).not.toContain('aria-label="Nova etiqueta"');
    expect(contacts).toContain("onChange={setTagIds}");
    expect(contacts).toContain("setAvailableTags((current)");
    expect(contacts).toContain("setTagIds((current) => [...new Set([...current, created.id])])");
  });
});
