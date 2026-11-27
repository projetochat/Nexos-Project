import { describe, expect, it, vi } from "vitest";
import { loadCustomerTemplateFields } from "./customer-template-fields";
const customer = { id: "customer-a", tenantId: "tenant-a", archivedAt: null };
const value = {
  tenantId: "tenant-a",
  customerId: "customer-a",
  fieldId: "field-a",
  fieldTable: "CUSTOMERS",
  value: "Premium",
  field: {
    tenantId: "tenant-a",
    table: "CUSTOMERS",
    archivedAt: null,
    label: "Plano",
    variableKey: "plano",
    type: "TEXT",
    mask: null,
  },
};
describe("customer template hydration", () => {
  it("does not query without grant or an active same-tenant customer", async () => {
    const client = { customerCustomFieldValue: { findMany: vi.fn() } };
    for (const reference of [
      null,
      { ...customer, tenantId: "other" },
      { ...customer, archivedAt: new Date() },
    ]) {
      expect(
        await loadCustomerTemplateFields(client as never, "tenant-a", reference, true),
      ).toEqual([]);
    }
    expect(await loadCustomerTemplateFields(client as never, "tenant-a", customer, false)).toEqual(
      [],
    );
    expect(client.customerCustomFieldValue.findMany).not.toHaveBeenCalled();
  });
  it("scopes the query and rejects foreign, archived or wrong-table results defensively", async () => {
    const client = {
      customerCustomFieldValue: {
        findMany: vi
          .fn()
          .mockResolvedValue([
            value,
            { ...value, tenantId: "other" },
            { ...value, customerId: "other" },
            { ...value, fieldTable: "CONTACTS" },
            { ...value, field: { ...value.field, tenantId: "other" } },
            { ...value, field: { ...value.field, table: "CONTACTS" } },
            { ...value, field: { ...value.field, archivedAt: new Date() } },
          ]),
      },
    };
    expect(await loadCustomerTemplateFields(client as never, "tenant-a", customer, true)).toEqual([
      {
        table: "CUSTOMERS",
        label: "Plano",
        variableKey: "plano",
        type: "TEXT",
        mask: null,
        value: "Premium",
      },
    ]);
    expect(client.customerCustomFieldValue.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          tenantId: "tenant-a",
          customerId: "customer-a",
          fieldTable: "CUSTOMERS",
          field: { tenantId: "tenant-a", table: "CUSTOMERS", archivedAt: null },
        },
      }),
    );
  });
});
