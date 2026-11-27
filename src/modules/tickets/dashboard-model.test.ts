import { describe, it, expect } from "vitest";
import type { ApiTicketSummary } from "@/lib/trixus-api";
import {
  ticketDashboardMetrics,
  ticketDashboardMonthRange,
  ticketDashboardDateRange,
} from "./dashboard-model";
const summary = (counts: Partial<ApiTicketSummary["counts"]>): ApiTicketSummary => ({
  total: Object.values(counts).reduce((a, b) => a + b, 0),
  counts: counts as ApiTicketSummary["counts"],
});
describe("ticket dashboard indicators", () => {
  it("groups legacy and current statuses without counting pending validation as completed", () => {
    const metrics = ticketDashboardMetrics(
      summary({
        ABERTO: 2,
        NA_FILA: 3,
        NOVO: 1,
        AGUARDANDO: 1,
        EM_ANDAMENTO: 2,
        EM_EXECUCAO: 3,
        CONCLUIDA: 4,
        RESOLVIDO: 2,
        FECHADO: 1,
        VALIDADO: 1,
        AGUARDANDO_APROVACAO: 6,
        REPROVADO: 2,
        CANCELADO: 1,
      }),
      summary({ AGUARDANDO_APROVACAO: 3 }),
    );
    expect(metrics).toMatchObject({
      open: 7,
      inProgress: 5,
      awaitingValidation: 4,
      completed: 4,
      awaitingApproval: 6,
      devAwaitingApproval: 3,
      rejected: 2,
      canceled: 1,
    });
    expect(
      metrics.open +
        metrics.inProgress +
        metrics.awaitingValidation +
        metrics.completed +
        metrics.awaitingApproval +
        metrics.rejected +
        metrics.canceled,
    ).toBe(metrics.total);
  });
  it("returns actual zeros for an empty dataset", () => {
    expect(Object.values(ticketDashboardMetrics(summary({}), summary({})))).toEqual(
      Array(9).fill(0),
    );
  });
  it("includes the complete final day of a leap-year month", () => {
    const range = ticketDashboardMonthRange("2028-02");
    expect(new Date(range.createdFrom).getTime()).toBe(new Date(2028, 1, 1).getTime());
    expect(new Date(range.createdTo).getTime()).toBe(new Date(2028, 2, 1).getTime() - 1);
  });
  it("rejects invalid months before querying the API", () => {
    expect(() => ticketDashboardMonthRange("2026-13")).toThrow("INVALID_DASHBOARD_MONTH");
  });
});

it("uses complete inclusive date boundaries and rejects incomplete intervals", () => {
  const range = ticketDashboardDateRange("2026-11-15", "2026-11-16")!;
  expect(range.createdFrom).toBe(new Date("2026-11-15T00:00:00").toISOString());
  expect(range.createdTo).toBe(
    new Date(new Date("2026-11-17T00:00:00").getTime() - 1).toISOString(),
  );
  expect(ticketDashboardDateRange("", "2026-11-16")).toBeUndefined();
  expect(ticketDashboardDateRange("2026-11-17", "2026-11-16")).toBeUndefined();
});
