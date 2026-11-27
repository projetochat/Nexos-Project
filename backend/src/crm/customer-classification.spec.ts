import type { Prisma } from "../generated/prisma";
import "reflect-metadata";
import { describe, it, expect, vi } from "vitest";
import { validate } from "class-validator";
import { CreateCustomerDto } from "./dto/create-customer.dto";
import { UpdateCustomerDto } from "./dto/update-customer.dto";
import { CustomerRegistryService } from "./customer-registry.service";
const actor = {
  tenantId: "tenant-a",
  roleKey: "tenant_admin",
  permissions: ["contacts.read", "contacts.create", "contacts.update"],
} as never;
function setup() {
  const customer = {
    id: "customer-a",
    tenantId: "tenant-a",
    name: "Cliente",
    isCustomer: true,
    isSupplier: false,
    contacts: [],
    branches: [],
    customerDepartments: [],
    customFieldValues: [],
  };
  const create = vi.fn(async ({ data }: Prisma.CustomerCreateArgs) => ({ ...customer, ...data }));
  const update = vi.fn(async ({ data }: Prisma.CustomerUpdateArgs) => ({
    ...customer,
    ...Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)),
  }));
  const tx = {
    $executeRaw: vi.fn(),
    $queryRaw: vi
      .fn()
      .mockImplementation(async (query: Prisma.Sql) =>
        query.sql.includes("registration_sequences") ? [{ currentNumber: 1 }] : [],
      ),
    customer: { create, update },
    contactCustomField: { findMany: vi.fn().mockResolvedValue([]) },
  };
  const prisma = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    customer: {
      findFirst: vi
        .fn()
        .mockImplementation(async ({ where }: Prisma.CustomerFindFirstArgs) =>
          where.id ? customer : null,
        ),
    },
    $transaction: vi.fn(async <T>(cb: (transaction: typeof tx) => Promise<T>) => cb(tx)),
  };
  return { service: new CustomerRegistryService(prisma as never, {} as never), prisma, tx };
}
describe("Customer classification", () => {
  it.each([
    [true, true],
    [false, false],
    [true, false],
    [false, true],
  ])("accepts both roles %s/%s", async (isCustomer, isSupplier) => {
    for (const Dto of [CreateCustomerDto, UpdateCustomerDto])
      expect(
        await validate(Object.assign(new Dto(), { name: "Cliente", isCustomer, isSupplier })),
      ).toEqual([]);
    const x = setup();
    expect(
      await x.service.createCustomer({ name: "Cliente", isCustomer, isSupplier }, actor),
    ).toMatchObject({ isCustomer, isSupplier });
  });
  it.each([null, "true", 1])("rejects nonboolean %s", async (value) => {
    for (const Dto of [CreateCustomerDto, UpdateCustomerDto])
      for (const key of ["isCustomer", "isSupplier"])
        expect(
          (await validate(Object.assign(new Dto(), { name: "Cliente", [key]: value }))).some(
            (e) => e.property === key,
          ),
        ).toBe(true);
  });
  it("defaults omitted roles on create", async () => {
    const x = setup();
    expect(await x.service.createCustomer({ name: "Cliente" }, actor)).toMatchObject({
      isCustomer: true,
      isSupplier: false,
    });
  });
  it("persists explicit false and tenant scoped lookup", async () => {
    const x = setup();
    expect(
      await x.service.updateCustomer("customer-a", { isCustomer: false, isSupplier: false }, actor),
    ).toMatchObject({ isCustomer: false, isSupplier: false });
    expect(x.prisma.customer.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "customer-a", tenantId: "tenant-a", archivedAt: null },
      }),
    );
  });
  it("preserves omitted roles on update", async () => {
    const x = setup();
    expect(await x.service.updateCustomer("customer-a", {}, actor)).toMatchObject({
      isCustomer: true,
      isSupplier: false,
    });
  });
  it("rejects missing or foreign customer before write", async () => {
    const x = setup();
    x.prisma.customer.findFirst.mockResolvedValue(null);
    await expect(x.service.updateCustomer("foreign", { isSupplier: true }, actor)).rejects.toThrow(
      "Cliente não encontrado",
    );
    expect(x.prisma.$transaction).not.toHaveBeenCalled();
  });
});
