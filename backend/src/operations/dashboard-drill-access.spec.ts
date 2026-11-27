import { describe, expect, it, vi } from "vitest";
import { OperationsController } from "./operations.controller";
describe("dashboard segment detail access", () => {
  it("keeps dashboard-only aggregate access and requires record access for detail", () => {
    const operations = {
      dashboardComponentData: vi.fn().mockReturnValue({ items: [] }),
      dashboardDrillDown: vi.fn(),
    };
    const controller = new OperationsController(operations as never);
    const current = { permissions: ["dashboard.read"], roleKey: "agent" };
    expect(controller.dashboardComponentData({ groupBy: "status" }, current as never)).toEqual({
      items: [],
    });
    expect(() =>
      controller.dashboardComponentData({ groupBy: "status", segment: "ABERTA" }, current as never),
    ).toThrow("Permissão insuficiente");
    expect(operations.dashboardDrillDown).not.toHaveBeenCalled();
  });
  it("uses revalidated grants rather than an administrator label bypass", () => {
    const operations = { dashboardDrillDown: vi.fn().mockReturnValue({ items: [] }) };
    const controller = new OperationsController(operations as never);
    expect(() =>
      controller.dashboardComponentData({ groupBy: "status", segment: "ABERTA" }, {
        permissions: [],
        roleKey: "tenant_admin",
      } as never),
    ).toThrow();
    controller.dashboardComponentData({ groupBy: "status", segment: "ABERTA" }, {
      permissions: ["conversations.read"],
    } as never);
    expect(operations.dashboardDrillDown).toHaveBeenCalledOnce();
  });
});
