// @vitest-environment jsdom
import * as React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { it, expect, vi } from "vitest";
import { RecordStatusFilter } from "./record-status-filter";
import { matchesRecordStatus } from "@/lib/record-status-filter";
it("matches legacy active records and explicit inactive records without hiding either for All", () => {
  expect(matchesRecordStatus(undefined, "active")).toBe(true);
  expect(matchesRecordStatus(false, "active")).toBe(false);
  expect(matchesRecordStatus(false, "inactive")).toBe(true);
  expect(matchesRecordStatus(true, "inactive")).toBe(false);
  expect(matchesRecordStatus(false, "all")).toBe(true);
});
it("presents All by default and emits the selected actual record status", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const onChange = vi.fn();
  try {
    await act(async () => root.render(<RecordStatusFilter value="all" onChange={onChange} />));
    const select = host.querySelector("select")!;
    expect(select.value).toBe("all");
    expect(Array.from(select.options).map((x) => x.textContent)).toEqual([
      "Todas",
      "Ativo",
      "Inativo",
    ]);
    await act(async () => {
      select.value = "inactive";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onChange).toHaveBeenCalledWith("inactive");
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});
it("allows plural labels without changing the status contract", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const onChange = vi.fn();
  try {
    await act(() =>
      root.render(
        <RecordStatusFilter
          value="all"
          allLabel="Todos"
          activeLabel="Ativos"
          inactiveLabel="Inativos"
          onChange={onChange}
        />,
      ),
    );
    const select = host.querySelector("select")!;
    expect([...select.options].map((o) => o.textContent)).toEqual(["Todos", "Ativos", "Inativos"]);
    await act(() => {
      select.value = "active";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onChange).toHaveBeenCalledWith("active");
  } finally {
    await act(() => root.unmount());
  }
});
