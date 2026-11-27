import { describe, expect, it, vi } from "vitest";
import { ticketDashboardSegmentWhere } from "./ticket-dashboard-drill";
import { TicketsService } from "./tickets.service";
describe("ticket dashboard detail", () => {
  it("keeps the complete open and completed dashboard buckets", () => {
    expect(ticketDashboardSegmentWhere("byStatus", "open")).toEqual({
      status: { in: ["ABERTO", "AGUARDANDO", "NOVO", "NA_FILA"] },
    });
    expect(ticketDashboardSegmentWhere("byStatus", "completed")).toEqual({
      status: { in: ["RESOLVIDO", "FECHADO", "VALIDADO"] },
    });
    expect(ticketDashboardSegmentWhere("completion", "remaining")).toEqual({
      status: { notIn: ["RESOLVIDO", "FECHADO", "VALIDADO"] },
    });
  });
  it("rejects arbitrary category or status input", () => {
    expect(() => ticketDashboardSegmentWhere("byCategory", "unknown")).toThrow();
    expect(() => ticketDashboardSegmentWhere("byStatus", "__proto__")).toThrow();
  });
  it("intersects the original visibility and period with the selected category", async () => {
    const original = {
      tenantId: "tenant-a",
      category: "SUPORTE",
      createdAt: { gte: new Date("2026-11-01T00:00:00Z") },
    };
    const findMany = vi.fn().mockResolvedValue([]),
      count = vi.fn().mockResolvedValue(0);
    const target = {
      visibleWhere: vi.fn().mockResolvedValue(original),
      prisma: {
        ticket: { findMany, count },
        $transaction: (q: Promise<unknown>[]) => Promise.all(q),
      },
    };
    await TicketsService.prototype.dashboardDrillDown.call(
      target as never,
      { page: 2, pageSize: 25 } as never,
      { roleKey: "tenant_admin" } as never,
      "byCategory",
      "DEV",
    );
    expect(findMany.mock.calls[0][0]).toMatchObject({
      where: { AND: [original, { category: "DEV" }] },
      skip: 25,
      take: 25,
    });
    expect(count.mock.calls[0][0].where).toEqual(findMany.mock.calls[0][0].where);
  });
  it("does not open the internal dashboard for portal identities", async () => {
    await expect(
      TicketsService.prototype.dashboardDrillDown.call(
        {} as never,
        {} as never,
        { roleKey: "customer_portal" } as never,
        "byStatus",
        "open",
      ),
    ).rejects.toThrow("Portal");
  });
});
