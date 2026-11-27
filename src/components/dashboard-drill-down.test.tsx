// @vitest-environment jsdom
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
const roots: Root[] = [];
function render(element: React.ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);
  React.act(() => root.render(element));
}
function cleanup() {
  for (const root of roots.splice(0)) React.act(() => root.unmount());
  document.body.replaceChildren();
}
function segmentButtons() {
  return Array.from(document.querySelectorAll("button")).filter(
    (button) => button.textContent === "Segmento A",
  );
}
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
import { DashboardComponentRenderer } from "./dashboard-component-renderer";
import { DashboardMaximizedContext } from "./dashboard-maximized-context";
vi.mock("recharts", () => {
  const Container = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  return {
    ResponsiveContainer: Container,
    BarChart: Container,
    Bar: Container,
    PieChart: Container,
    Pie: Container,
    LineChart: Container,
    Line: Container,
    CartesianGrid: () => null,
    Cell: () => null,
    LabelList: () => null,
    Tooltip: () => null,
    XAxis: () => null,
    YAxis: () => null,
  };
});
afterEach(cleanup);
const data = [{ id: "segment-a", nome: "Segmento A", total: 3 }];
describe("dashboard drill-down interaction", () => {
  it("opens the exact segment through an accessible legend with expanded context", () => {
    const open = vi.fn();
    render(
      <DashboardMaximizedContext.Provider value>
        <DashboardComponentRenderer
          visualization="donut"
          columns={1}
          valueMode="count"
          data={data}
          onDrillDown={open}
        />
      </DashboardMaximizedContext.Provider>,
    );
    const buttons = segmentButtons();
    React.act(() => buttons[buttons.length - 1].click());
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ id: "segment-a", total: 3 }), {
      maximized: true,
    });
  });
  it.each(["cards", "line"] as const)(
    "does not offer drill-down for excluded %s",
    (visualization) => {
      render(
        <DashboardComponentRenderer
          visualization={visualization}
          columns={1}
          valueMode="count"
          data={data}
          onDrillDown={vi.fn()}
        />,
      );
      expect(segmentButtons()).toHaveLength(0);
    },
  );
  it("shows supplied details inside expanded space instead of creating a dialog", () => {
    render(
      <DashboardMaximizedContext.Provider value>
        <DashboardComponentRenderer
          visualization="donut"
          columns={1}
          valueMode="count"
          data={data}
          drillDown={<p>Registros do segmento</p>}
        />
      </DashboardMaximizedContext.Provider>,
    );
    expect(document.body.textContent).toContain("Registros do segmento");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.querySelector('[aria-label="Legenda do gráfico"]')).toBeNull();
  });
});
