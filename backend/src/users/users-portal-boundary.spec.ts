import "reflect-metadata";
import { describe, expect, it, vi } from "vitest";
import { UsersController } from "./users.controller";

describe("internal attendant boundary", () => {
  it("scopes the list to internal memberships of the current tenant", async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const controller = new UsersController(
      { tenantMembership: { findMany } } as never,
      {} as never,
    );
    await controller.list({ tenantId: "tenant-a" } as never);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tenantId: "tenant-a", role: { key: { not: "customer_portal" } } },
      }),
    );
  });
  it("rejects portal memberships before exposing attendant details", async () => {
    const findFirst = vi.fn().mockResolvedValue({ role: { key: "customer_portal" } });
    const controller = new UsersController(
      { tenantMembership: { findFirst } } as never,
      {} as never,
    );
    await expect(
      controller.findOne("portal-id", { tenantId: "tenant-a" } as never),
    ).rejects.toThrow("Usuário não encontrado.");
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "portal-id", tenantId: "tenant-a", role: { key: { not: "customer_portal" } } },
      }),
    );
  });
  it("rejects portal vacation access before reading its configuration", async () => {
    const findFirst = vi.fn().mockResolvedValue(null);
    const assertFeature = vi.fn();
    const controller = new UsersController(
      { tenantMembership: { findFirst } } as never,
      { assertFeature } as never,
    );
    await expect(
      controller.vacationConfiguration("portal-id", { tenantId: "tenant-a" } as never),
    ).rejects.toThrow("Usuário não encontrado.");
    expect(assertFeature).not.toHaveBeenCalled();
  });
});
