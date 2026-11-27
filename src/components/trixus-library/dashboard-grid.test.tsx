import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { DashboardGrid } from "./dashboard-grid";
it("retains the configured widths and card identity while providing a scoped layout boundary", () => {
  const configuration = Object.freeze([
    { columns: 2, visualization: "table" },
    { columns: 4, visualization: "cards" },
  ]);
  const markup = renderToStaticMarkup(
    <DashboardGrid cardLayout="widgets-two" role="status" aria-busy="true" aria-live="polite">
      {configuration.map((item, i) => (
        <div
          key={i}
          data-dashboard-columns={item.columns}
          data-dashboard-visualization={item.visualization}
        >
          BI
        </div>
      ))}
    </DashboardGrid>,
  );
  expect(markup).toContain("dashboard-layout-boundary");
  expect(markup).toContain('data-dashboard-layout="widgets-two"');
  expect(markup).toContain('data-dashboard-columns="2"');
  expect(markup).toContain('data-dashboard-columns="4"');
  expect(markup).toContain('data-dashboard-visualization="cards"');
  expect(markup).toContain('aria-busy="true"');
  expect(markup).toContain('aria-live="polite"');
  expect(configuration[0].columns).toBe(2);
});
