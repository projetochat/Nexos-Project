import type { Prisma } from "../generated/prisma";
import { expect, it, vi } from "vitest";
import { ConversationsController } from "./conversations.controller";

it.each(["tenant_admin", "agent"])(
  "lists conversations without selecting CRM-only customer flags (%s)",
  async (roleKey) => {
    const findMany = vi.fn(async ({ include }) => {
      const customer = include.contact.include.customer;
      // Emulates the installed Chat column boundary: a wildcard read is rejected.
      if (
        customer === true ||
        customer.include ||
        customer.select?.isCustomer ||
        customer.select?.isSupplier
      )
        throw new Error("42501 customers");
      expect(customer.select).toMatchObject({
        id: true,
        tenantId: true,
        name: true,
        color: true,
        archivedAt: true,
      });
      expect(customer.select.customFieldValues).toBeUndefined();
      return [];
    });
    const count = vi.fn(async () => 0);
    const db = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      conversation: { findMany, count },
      $transaction: async (values: Promise<unknown>[]) => Promise.all(values),
    };
    const controller = new ConversationsController(
      db as never,
      {} as never,
      {} as never,
      { enqueueMissing: vi.fn(), enqueuePlaceholderNames: vi.fn() } as never,
      {} as never,
      {} as never,
    );
    await expect(
      controller.list(
        { tab: "fila" } as never,
        {
          tenantId: "tenant-a",
          roleKey,
          permissions: [],
          connectionIds: [],
          chatDepartmentIds: [],
        } as never,
      ),
    ).resolves.toMatchObject({ items: [], total: 0 });
    expect(findMany).toHaveBeenCalledOnce();
  },
);

it("loads customer values in one bounded query using only the approved columns and current tenant", async () => {
  const value = {
    tenantId: "tenant-a",
    customerId: "customer-a",
    fieldId: "field-a",
    fieldTable: "CUSTOMERS",
    value: "VIP",
    field: {
      tenantId: "tenant-a",
      table: "CUSTOMERS",
      archivedAt: null,
      label: "Segmento",
      variableKey: "segmento",
      type: "TEXT",
      mask: null,
    },
  };
  const read = vi.fn(async () => [value]);
  const controller = new ConversationsController(
    { $queryRaw: read } as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  const customer: {
    id: string;
    tenantId: string;
    archivedAt: null;
    customFieldValues?: (typeof value)[];
  } = { id: "customer-a", tenantId: "tenant-a", archivedAt: null };
  const foreign: {
    id: string;
    tenantId: string;
    archivedAt: null;
    customFieldValues?: (typeof value)[];
  } = { id: "foreign", tenantId: "tenant-b", archivedAt: null };
  await (
    controller as unknown as {
      populateCustomerAdditionalFields: ConversationsController["populateCustomerAdditionalFields"];
    }
  ).populateCustomerAdditionalFields(
    [{ contact: { customer } }, { contact: { customer } }, { contact: { customer: foreign } }],
    { tenantId: "tenant-a", roleKey: "tenant_admin" },
  );
  expect(read).toHaveBeenCalledOnce();
  const sql = read.mock.calls[0][0] as Prisma.Sql;
  expect(sql.strings.join("")).not.toContain('v."id"');
  expect(sql.values).toEqual(["tenant-a", "customer-a"]);
  expect(customer.customFieldValues).toEqual([value]);
  expect(foreign.customFieldValues).toBeUndefined();
});

it("does not load customer field values for an actor without additional-field access", async () => {
  const read = vi.fn();
  const controller = new ConversationsController(
    { $queryRaw: read } as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  await (
    controller as unknown as {
      populateCustomerAdditionalFields: ConversationsController["populateCustomerAdditionalFields"];
    }
  ).populateCustomerAdditionalFields(
    [{ contact: { customer: { id: "customer-a", tenantId: "tenant-a", archivedAt: null } } }],
    { tenantId: "tenant-a", roleKey: "agent", permissions: [] },
  );
  expect(read).not.toHaveBeenCalled();
});
