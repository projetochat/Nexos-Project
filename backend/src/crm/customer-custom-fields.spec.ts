import type { Prisma } from "../generated/prisma";
import "reflect-metadata";
import { describe, it, expect, vi } from "vitest";
import { CustomerRegistryService } from "./customer-registry.service";
import { ContactCatalogService } from "./contact-catalog.service";
const actor = {
  tenantId: "tenant-a",
  roleKey: "tenant_admin",
  permissions: ["contacts.read", "contacts.create", "contacts.update"],
} as never;
const definition = {
  id: "field-a",
  tenantId: "tenant-a",
  table: "CUSTOMERS",
  label: "Código",
  variableKey: "codigo",
  type: "TEXT",
  mask: null,
  options: [],
  required: false,
  archivedAt: null,
};
function setup(fields: (typeof definition)[] = [definition]) {
  const customer = {
    id: "customer-a",
    tenantId: "tenant-a",
    name: "Cliente",
    contacts: [],
    branches: [],
    customerDepartments: [],
    customFieldValues: [],
  };
  const upsert = vi.fn(
    async (input: { create: Prisma.CustomerCustomFieldValueUncheckedCreateInput }) => ({
      ...input.create,
      field: fields.find((field) => field.id === input.create.fieldId),
      id: "value-a",
      createdAt: new Date(),
      updatedAt: new Date(),
    }),
  );
  const tx = {
    $queryRaw: vi
      .fn()
      .mockImplementation(async (query: Prisma.Sql) =>
        query.sql.includes("registration_sequences") ? [{ currentNumber: 1 }] : [],
      ),
    customer: {
      create: vi.fn().mockResolvedValue(customer),
      update: vi.fn().mockResolvedValue(customer),
    },
    contactCustomField: { findMany: vi.fn().mockResolvedValue(fields) },
    customerCustomFieldValue: { upsert },
  };
  const prisma = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    customer: { findFirst: vi.fn().mockResolvedValue(null) },
    $transaction: vi.fn(async <T>(cb: (transaction: typeof tx) => Promise<T>) => cb(tx)),
  };
  const service = new CustomerRegistryService(prisma as never, {} as never);
  return { service, prisma, tx, customer };
}
describe("Customer additional fields", () => {
  it("creates customer and target-scoped field values in the same transaction", async () => {
    const x = setup();
    const result = await x.service.createCustomer(
      { name: "Cliente", customFields: { "field-a": " código " } },
      actor,
    );
    expect(x.tx.customer.create).toHaveBeenCalled();
    expect(x.tx.contactCustomField.findMany).toHaveBeenCalledWith({
      where: { tenantId: "tenant-a", table: "CUSTOMERS", archivedAt: null },
    });
    expect(x.tx.customerCustomFieldValue.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: {
          tenantId: "tenant-a",
          customerId: "customer-a",
          fieldId: "field-a",
          fieldTable: "CUSTOMERS",
          value: "código",
        },
      }),
    );
    expect(result.customFields).toEqual({ "field-a": "código" });
    expect(result.customFieldValues).toEqual([
      expect.objectContaining({ variableKey: "codigo", qualifiedVariableKey: "cliente.codigo" }),
    ]);
    expect(x.prisma.$transaction).toHaveBeenCalledOnce();
  });
  it("rejects another target/tenant field before storing any value", async () => {
    const x = setup([]);
    await expect(
      x.service.createCustomer({ name: "Cliente", customFields: { "field-foreign": "x" } }, actor),
    ).rejects.toThrow("não foram encontrados nesta tabela");
    expect(x.tx.customerCustomFieldValue.upsert).not.toHaveBeenCalled();
  });
  it("does not silently skip required fields on create", async () => {
    const x = setup([{ ...definition, required: true }]);
    await expect(x.service.createCustomer({ name: "Cliente" }, actor)).rejects.toThrow(
      "Campo obrigatório",
    );
    expect(x.tx.customerCustomFieldValue.upsert).not.toHaveBeenCalled();
  });
  it.each([
    [{ ...definition, type: "LIST", options: ["Permitido"] }, "Outro", "Opção inválida"],
    [{ ...definition, type: "CHECKBOX" }, "not-a-boolean", "Valor inválido"],
    [{ ...definition, type: "DATE" }, "not-a-date", "Data inválida"],
    [{ ...definition, type: "NUMBER" }, "...", "Número inválido"],
  ] as const)("validates %o", async (field, value, message) => {
    const x = setup([field]);
    await expect(
      x.service.createCustomer({ name: "Cliente", customFields: { "field-a": value } }, actor),
    ).rejects.toThrow(message);
    expect(x.tx.customerCustomFieldValue.upsert).not.toHaveBeenCalled();
  });
  it("rejects writes without additional-field permission before the transaction", async () => {
    const x = setup();
    await expect(
      x.service.createCustomer({ name: "Cliente", customFields: { "field-a": "x" } }, {
        tenantId: "tenant-a",
        roleKey: "agent",
        permissions: ["contacts.create"],
      } as never),
    ).rejects.toThrow("Permissão de Campos Adicionais");
    expect(x.prisma.$transaction).not.toHaveBeenCalled();
  });
  it("does not expose stored values without permission or from wrong scope", () => {
    const x = setup();
    const value = { tenantId: "tenant-a", fieldId: "field-a", value: "private", field: definition };
    const customer = { ...x.customer, customFieldValues: [value] } as never;
    expect(
      x.service.serializeCustomer(customer, { roleKey: "agent", permissions: ["contacts.read"] }),
    ).not.toHaveProperty("customFields");
    expect(
      x.service.serializeCustomer(
        {
          ...x.customer,
          customFieldValues: [
            { ...value, tenantId: "tenant-b" },
            { ...value, field: { ...definition, table: "CONTACTS" } },
          ],
        } as never,
        { roleKey: "tenant_admin" },
      ),
    ).toMatchObject({ customFields: {}, customFieldValues: [] });
  });
});
describe("Field target catalogue", () => {
  it("defaults to Contact definitions and lists both targets only explicitly", async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const service = new ContactCatalogService({ contactCustomField: { findMany } } as never);
    await service.listContactCustomFields(actor);
    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { tenantId: "tenant-a", archivedAt: null, table: "CONTACTS" },
      }),
    );
    await service.listContactCustomFields(actor, "ALL");
    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: { tenantId: "tenant-a", archivedAt: null } }),
    );
    await expect(service.listContactCustomFields(actor, "OTHER" as never)).rejects.toThrow(
      "Tabela",
    );
  });
  it("scopes name uniqueness to the chosen table", async () => {
    const findFirst = vi.fn().mockResolvedValue(null);
    const service = new ContactCatalogService({ contactCustomField: { findFirst } } as never);
    await service.assertContactCustomFieldNameAvailable(
      "Código",
      "tenant-a",
      undefined,
      "CUSTOMERS",
    );
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ tenantId: "tenant-a", table: "CUSTOMERS" }),
      }),
    );
  });
  it("never changes a definition target after creation", async () => {
    const update = vi.fn();
    const service = new ContactCatalogService({
      contactCustomField: { findFirst: vi.fn().mockResolvedValue(definition), update },
    } as never);
    await expect(
      service.updateContactCustomField("field-a", { table: "CONTACTS" } as never, actor),
    ).rejects.toThrow("não pode ser alterada");
    expect(update).not.toHaveBeenCalled();
  });
});
