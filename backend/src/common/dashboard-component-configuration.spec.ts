import { it, expect } from "vitest";
import { validateDashboardComponents } from "./dashboard-component-configuration";
const component = {
  id: "native",
  title: "Indicador",
  visible: true,
  visualization: "cards",
  columns: 1,
  dataSource: "records",
  groupBy: "total",
  valueMode: "count",
};
it("valida configuração e preserva ordem", () => {
  expect(
    validateDashboardComponents([{ ...component, id: "b" }, component], ["total"]).map((c) => c.id),
  ).toEqual(["b", "native"]);
});
it("recusa fonte externa, métrica desconhecida, duplicatas e ausência de visíveis", () => {
  for (const value of [
    [],
    [component, component],
    [{ ...component, visible: false }],
    [{ ...component, dataSource: "contacts" }],
    [{ ...component, groupBy: "foreign" }],
    [{ ...component, columns: 5 }],
    [{ ...component, tenantId: "other" }],
  ])
    expect(() => validateDashboardComponents(value, ["total"])).toThrow();
});
