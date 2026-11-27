import "reflect-metadata";
import { describe, expect, it, vi } from "vitest";
import { UsersController } from "./users.controller";
describe("company and financial profile administration", () => {
  it.each(["company", "financial"] as const)(
    "rejects a common profile at %s before database reads",
    async (method) => {
      const db = { tenant: { findUniqueOrThrow: vi.fn() }, invoice: { findMany: vi.fn() } };
      const controller = new UsersController(db as never, {} as never, {} as never);
      await expect(
        controller[method]({ roleKey: "agent", tenantId: "tenant" } as never),
      ).rejects.toThrow("Administrador");
      expect(db.tenant.findUniqueOrThrow).not.toHaveBeenCalled();
      expect(db.invoice.findMany).not.toHaveBeenCalled();
    },
  );
  it("preserves tenant-scoped financial reads for an administrator", async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const controller = new UsersController(
      { invoice: { findMany } } as never,
      {} as never,
      {} as never,
    );
    expect(
      await controller.financial({ roleKey: "tenant_admin", tenantId: "tenant" } as never),
    ).toEqual([]);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tenantId: "tenant" } }),
    );
  });
});
