import { describe, expect, it } from "vitest";
import { chatDistributionData } from "./dashboard-chat-distribution";
import {
  dashboardPieLegendItems,
  dashboardPieLegendValue,
  normalizeDashboardData,
} from "./dashboard-visual-data";

describe("Chat distribution", () => {
  it("keeps all five tab groups in order with the approved colors and real counts", () => {
    const data = chatDistributionData({ ativas: 39, standby: 2, fila: 10, leads: 3, fechadas: 7 });
    expect(data.map((item) => [item.nome, item.total, item.cor])).toEqual([
      ["Ativas", 39, "#16a34a"],
      ["Stand By", 2, "#eab308"],
      ["Fila", 10, "#3b82f6"],
      ["Leads", 3, "#ef4444"],
      ["Fechadas", 7, "#1e40af"],
    ]);
    expect(data.reduce((sum, item) => sum + item.total, 0)).toBe(61);
  });
  it("shows raw quantities in legends even when slices show percentages, including zero groups", () => {
    const data = chatDistributionData({ ativas: 39, fechadas: 1 });
    const items = dashboardPieLegendItems(
      normalizeDashboardData(data, "percentage", 1, "donut", true),
    );
    expect(items.map((item) => `${item.nome} (${dashboardPieLegendValue(item, "count")})`)).toEqual(
      ["Ativas (39)", "Stand By (0)", "Fila (0)", "Leads (0)", "Fechadas (1)"],
    );
    expect(items[0].percentageLabel).toBe("97,5%");
  });
});
