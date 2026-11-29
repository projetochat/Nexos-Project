import "reflect-metadata";
import { describe, it, expect, vi } from "vitest";
import { UsersController } from "./users.controller";
describe("attendant vacation status projection", () => {
  it("reads the saved enable flag in the tenant list without per-member requests", async () => {
    const member = (id: string, vacationPlan: unknown) => ({
      id,
      tenantId: "tenant",
      status: "ACTIVE",
      createdAt: new Date(),
      updatedAt: new Date(),
      presentationName: id,
      user: { id, email: id + "@example.test", status: "ACTIVE" },
      role: { id: "role", key: "agent", name: "Atendente" },
      departments: [],
      vacationPlan,
    });
    const findMany = vi
      .fn()
      .mockResolvedValue([
        member("enabled", { enabled: true }),
        member("disabled", { enabled: false }),
        member("absent", null),
      ]);
    const controller = new UsersController(
      { tenantMembership: { findMany } } as never,
      {} as never,
    );
    const result = await controller.list({ tenantId: "tenant" } as never);
    expect(findMany).toHaveBeenCalledOnce();
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tenantId: "tenant", role: { key: { not: "customer_portal" } } },
        include: expect.objectContaining({ vacationPlan: { select: { enabled: true } } }),
      }),
    );
    expect(Object.fromEntries(result.map((row) => [row.id, row.vacationEnabled]))).toEqual({
      enabled: true,
      disabled: false,
      absent: false,
    });
  });
});
