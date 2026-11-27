import { describe, expect, it, vi } from "vitest";
import { ProductCatalogService } from "./product-catalog.service";

describe("product registration number", () => {
  const input = {
    name: "Produto",
    description: "Descrição",
    icon: "Package",
    status: "ACTIVE",
    items: [],
  } as never;
  function setup() {
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([{ currentNumber: 8 }]),
      catalogProduct: {
        create: vi.fn().mockImplementation(async ({ data }) => ({ id: "product-id", ...data })),
        findUniqueOrThrow: vi.fn().mockResolvedValue({ id: "product-id", registrationNumber: 8 }),
      },
      platformAuditLog: { create: vi.fn() },
    };
    const prisma = { $transaction: vi.fn(async (callback) => callback(tx)) };
    return { tx, prisma, service: new ProductCatalogService(prisma as never) };
  }
  it("allocates and saves the immutable number inside the same transaction as the product and audit", async () => {
    const { service, tx, prisma } = setup();
    const result = await service.save(null, input, { userId: "actor" } as never);
    expect(prisma.$transaction).toHaveBeenCalledOnce();
    expect(tx.$queryRaw.mock.calls[0][0].values).toEqual(["products:global"]);
    expect(tx.catalogProduct.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ registrationNumber: 8 }),
    });
    expect(tx.platformAuditLog.create).toHaveBeenCalledOnce();
    expect(result).toMatchObject({ id: "product-id", registrationNumber: 8 });
  });
  it("does not create a product or audit record if allocation fails", async () => {
    const { service, tx } = setup();
    tx.$queryRaw.mockResolvedValue([]);
    await expect(service.save(null, input, { userId: "actor" } as never)).rejects.toThrow(
      "reservar",
    );
    expect(tx.catalogProduct.create).not.toHaveBeenCalled();
    expect(tx.platformAuditLog.create).not.toHaveBeenCalled();
  });
});
