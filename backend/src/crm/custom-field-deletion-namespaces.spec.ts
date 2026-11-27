import "reflect-metadata";
import { describe, expect, it, vi } from "vitest";
import { ContactCatalogService } from "./contact-catalog.service";
import { hasDeletionVariableReference } from "./contact-catalog-values";

function setup(table: "CONTACTS" | "CUSTOMERS", text: string) {
  const now = new Date("2026-11-13T00:00:00Z");
  const db = {
    contactCustomField: {
      findFirst: vi.fn().mockResolvedValue({
        id: "field",
        label: "Código",
        variableKey: "codigo",
        table,
        updatedAt: now,
      }),
    },
    contactCustomFieldValue: { findMany: vi.fn().mockResolvedValue([]) },
    customerCustomFieldValue: {
      findMany: vi
        .fn()
        .mockResolvedValue([
          { id: "value", updatedAt: now, customer: { id: "customer", name: "Acme" } },
        ]),
    },
    quickReply: {
      findMany: vi
        .fn()
        .mockResolvedValue([
          { id: "reply", title: "Resposta", content: text, messages: [], updatedAt: now },
        ]),
    },
    campaign: { findMany: vi.fn().mockResolvedValue([]) },
    automationRule: { findMany: vi.fn().mockResolvedValue([]) },
    schedule: { findMany: vi.fn().mockResolvedValue([]) },
  };
  return { db, service: new ContactCatalogService(db as never) };
}
describe("field deletion namespace references", () => {
  it.each([
    ["CONTACTS", "{{codigo}}", true],
    ["CONTACTS", "{{ contato.codigo }}", true],
    ["CONTACTS", "{{cliente.codigo}}", false],
    ["CUSTOMERS", "{{cliente.codigo}}", true],
    ["CUSTOMERS", "{{codigo}}", false],
    ["CUSTOMERS", "{{contato.codigo}}", false],
    ["CONTACTS", "{{contato_codigo}}", false],
    ["CUSTOMERS", "{{cliente_codigo}}", false],
  ] as const)("scopes %s references %s", async (table, text, blocked) => {
    const { service, db } = setup(table, text);
    const preview = await service.buildCustomFieldDeletionPreview("field", "tenant");
    expect(Boolean(preview.blockedReason)).toBe(blocked);
    expect(preview.dependencies.find((item) => item.id === "templates")?.count).toBe(
      blocked ? 1 : 0,
    );
    expect(db.quickReply.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tenantId: "tenant", archivedAt: null } }),
    );
    if (table === "CUSTOMERS") {
      expect(db.contactCustomFieldValue.findMany).not.toHaveBeenCalled();
      expect(preview.record.identifiers).toContainEqual({ label: "Tabela", value: "CLIENTES" });
      expect(preview.dependencies[0].items[0].label).toBe("Acme");
    }
  });
  it("includes reference revisions in snapshot and preserves template content", async () => {
    const { service, db } = setup("CUSTOMERS", "{{cliente.codigo}}");
    const first = await service.buildCustomFieldDeletionPreview("field", "tenant");
    db.quickReply.findMany.mockResolvedValue([
      {
        id: "reply",
        title: "Resposta",
        content: "{{cliente.codigo}}",
        messages: [],
        updatedAt: new Date("2026-11-13T01:00:00Z"),
      },
    ]);
    const next = await service.buildCustomFieldDeletionPreview("field", "tenant");
    expect(next.snapshotToken).not.toBe(first.snapshotToken);
  });
  it("matches normalized actual template text recursively without flattening scopes", () => {
    expect(
      hasDeletionVariableReference(
        { messages: [{ text: "{{ CLIENTE.CÓDIGO }}" }] },
        "{{cliente.codigo}}",
      ),
    ).toBe(true);
    expect(hasDeletionVariableReference("{{cliente_codigo}}", "{{cliente.codigo}}")).toBe(false);
    expect(
      hasDeletionVariableReference({ "{{cliente.codigo}}": "literal" }, "{{cliente.codigo}}"),
    ).toBe(false);
  });
});
