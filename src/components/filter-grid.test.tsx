// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { FilterGrid } from "./filter-grid";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
it("counts visible fields, prioritizes search and excludes clear actions", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await React.act(() =>
    root.render(
      <FilterGrid>
        <label data-filter-field>
          Busca
          <div data-filter-search>
            <input />
          </div>
        </label>
        <label>
          Status
          <select />
        </label>
        <label>
          Cliente
          <select />
        </label>
        <button aria-label="Limpar filtros">Limpar filtros</button>
      </FilterGrid>,
    ),
  );
  expect(host.querySelectorAll("[data-filter-item]")).toHaveLength(3);
  expect(host.querySelector("[data-filter-wide]")?.textContent).toContain("Busca");
  await React.act(() =>
    root.render(
      <FilterGrid>
        <label data-filter-field>
          Busca
          <div data-filter-search>
            <input />
          </div>
        </label>
        <label>
          Status
          <select />
        </label>
      </FilterGrid>,
    ),
  );
  expect(host.querySelector("[data-filter-wide]")).toBeNull();
  await React.act(() => root.unmount());
  host.remove();
});
it("flattens date groups and makes period wide only for odd field totals", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  await React.act(() =>
    root.render(
      <FilterGrid>
        <div>
          <label>
            Período
            <select />
          </label>
          <label data-filter-field>
            Inicial
            <div>
              <input />
              <input type="date" />
            </div>
          </label>
          <label>
            Final
            <input />
          </label>
        </div>
      </FilterGrid>,
    ),
  );
  expect(host.querySelectorAll("[data-filter-item]")).toHaveLength(3);
  expect(host.querySelector("[data-filter-wide]")?.textContent).toBe("Período");
  expect(host.querySelector("[data-filter-group]")).not.toBeNull();
  await React.act(() => root.unmount());
});

it("gives search priority over period and ignores CSS-hidden fields", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await React.act(() =>
    root.render(
      <FilterGrid>
        <label>
          Busca
          <div data-filter-search>
            <input />
          </div>
        </label>
        <label>
          Período
          <select />
        </label>
        <label>
          Inicial
          <input />
        </label>
        <label>
          Final
          <input />
        </label>
        <label>
          Status
          <select />
        </label>
        <label style={{ display: "none" }}>
          Oculto
          <input />
        </label>
      </FilterGrid>,
    ),
  );
  expect(host.querySelectorAll("[data-filter-item]")).toHaveLength(5);
  expect(host.querySelectorAll("[data-filter-wide]")).toHaveLength(1);
  expect(host.querySelector("[data-filter-wide]")?.textContent).toBe("Busca");
  await React.act(() => root.unmount());
  host.remove();
});

it("limits desktop to eight columns and places date fields after other filters", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  await React.act(() =>
    root.render(
      <FilterGrid>
        <label>
          Período
          <select />
        </label>
        <label>
          Dt. Inicial
          <input />
        </label>
        <label>
          Dt. Final
          <input />
        </label>
        {Array.from({ length: 6 }, (_, i) => (
          <label key={i}>
            Campo {i}
            <input />
          </label>
        ))}
        <button aria-label="Limpar filtros">Limpar</button>
      </FilterGrid>,
    ),
  );
  expect(host.querySelector("[data-filter-grid]")?.getAttribute("style")).toContain(
    "--filter-columns: 8",
  );
  expect(
    [...host.querySelectorAll("[data-filter-date-order]")].map((x) =>
      x.getAttribute("data-filter-date-order"),
    ),
  ).toEqual(["1", "2", "3"]);
  expect(host.querySelector("[data-filter-action]")?.textContent).toBe("Limpar");
  expect(host.querySelector("[data-filter-last]")).toBeNull();
  expect(host.querySelector("[data-filter-equal-action]")).not.toBeNull();
  await React.act(() => root.unmount());
});

it("keeps standalone labels and composite date controls together as one field", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await React.act(() =>
    root.render(
      <FilterGrid>
        <div>
          <label>Busca</label>
          <div data-filter-search>
            <input />
          </div>
        </div>
        <div>
          <label>Situação</label>
          <select />
        </div>
        <div>
          <label>Período</label>
          <select />
        </div>
        <div>
          <label>Dt. Inicial</label>
          <div>
            <input />
            <input type="date" />
          </div>
        </div>
        <div>
          <label>Dt. Final</label>
          <div>
            <input />
            <input type="date" />
          </div>
        </div>
      </FilterGrid>,
    ),
  );
  expect(host.querySelectorAll("[data-filter-item]")).toHaveLength(5);
  expect(host.querySelector("[data-filter-group]")).toBeNull();
  const dates = host.querySelectorAll("[data-filter-date-order]");
  expect([...dates].map((node) => node.getAttribute("data-filter-date-order"))).toEqual([
    "1",
    "2",
    "3",
  ]);
  expect(dates[1].querySelectorAll("input")).toHaveLength(2);
  expect(dates[2].querySelector("label")?.textContent).toBe("Dt. Final");
  expect(host.querySelector("[data-filter-wide]")?.textContent).toBe("Busca");
  await React.act(() => root.unmount());
  host.remove();
});

it.each([2, 3, 4, 5, 6, 8])(
  "marks only a search panel with %i fields for the approved desktop/tablet proportions",
  async (count) => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    try {
      await React.act(() =>
        root.render(
          <FilterGrid>
            <label>
              Busca
              <div data-filter-search>
                <input />
              </div>
            </label>
            {Array.from({ length: count - 1 }, (_, i) => (
              <label key={i}>
                Filtro {i}
                <select />
              </label>
            ))}
            <button aria-label="Limpar filtros">Limpar</button>
          </FilterGrid>,
        ),
      );
      const panel = host.querySelector("[data-filter-grid]")!;
      expect(panel.hasAttribute("data-filter-proportional")).toBe(count <= 5);
      expect(host.querySelectorAll("[data-filter-search-field]")).toHaveLength(count <= 5 ? 1 : 0);
      expect(panel.getAttribute("data-filter-count")).toBe(String(count));
      expect((panel as HTMLElement).style.getPropertyValue("--filter-proportional-columns")).toBe(
        count <= 5
          ? [
              `minmax(0,${100 - 15 * (count - 1)}fr)`,
              ...Array(count - 1).fill("minmax(0,15fr)"),
            ].join(" ")
          : "",
      );
    } finally {
      await React.act(() => root.unmount());
      host.remove();
    }
  },
);
it("leaves Chat compact panels and panels without Search on the existing layout", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await React.act(() =>
      root.render(
        <FilterGrid data-compact-chat-filters>
          <label>
            Busca
            <input type="search" />
          </label>
          <label>
            Instância
            <select />
          </label>
        </FilterGrid>,
      ),
    );
    expect(host.querySelector("[data-filter-proportional]")).toBeNull();
    await React.act(() =>
      root.render(
        <FilterGrid>
          <label>
            Instância
            <select />
          </label>
          <label>
            Cliente
            <select />
          </label>
        </FilterGrid>,
      ),
    );
    expect(host.querySelector("[data-filter-proportional]")).toBeNull();
  } finally {
    await React.act(() => root.unmount());
  }
});

it.each([2, 3, 4, 5])("supports the scoped 15 percent layout for %i fields", async (count) => {
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await React.act(() =>
      root.render(
        <FilterGrid otherFieldPercent={15}>
          <label>
            Busca
            <input type="search" />
          </label>
          {Array.from({ length: count - 1 }, (_, i) => (
            <label key={i}>
              Filtro
              <select />
            </label>
          ))}
        </FilterGrid>,
      ),
    );
    expect(
      (host.querySelector("[data-filter-grid]") as HTMLElement).style.getPropertyValue(
        "--filter-proportional-columns",
      ),
    ).toBe(
      [`minmax(0,${100 - 15 * (count - 1)}fr)`, ...Array(count - 1).fill("minmax(0,15fr)")].join(
        " ",
      ),
    );
  } finally {
    await React.act(() => root.unmount());
  }
});

it("reserves clear-action space from Search and releases it when cleared", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const content = (action: boolean) => (
    <FilterGrid>
      <label>
        Busca
        <input type="search" />
      </label>
      <label>
        Situação
        <select />
      </label>
      {action && <button aria-label="Limpar filtros">Limpar</button>}
    </FilterGrid>
  );
  try {
    await React.act(() => root.render(content(true)));
    const panel = host.querySelector("[data-filter-grid]") as HTMLElement;
    expect(panel.hasAttribute("data-filter-search-action")).toBe(true);
    expect(host.querySelector("[data-filter-last]")).toBeNull();
    expect(panel.style.getPropertyValue("--filter-action-columns")).toContain(
      "0.85 - var(--filter-action-space)",
    );
    expect(panel.style.getPropertyValue("--filter-action-columns")).toContain("0.15)");
    await React.act(() => root.render(content(false)));
    expect(panel.hasAttribute("data-filter-search-action")).toBe(false);
    expect(panel.style.getPropertyValue("--filter-action-columns")).toBe("");
  } finally {
    await React.act(() => root.unmount());
  }
});
it("renders the library clear action only while filters are active and calls the provided reset", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  let cleared = 0;
  try {
    await React.act(() =>
      root.render(
        <FilterGrid clearFilters={{ active: false, onClear: () => cleared++ }}>
          <label>
            Busca
            <input type="search" />
          </label>
        </FilterGrid>,
      ),
    );
    expect(host.querySelector('[aria-label="Limpar filtros"]')).toBeNull();
    await React.act(() =>
      root.render(
        <FilterGrid clearFilters={{ active: true, onClear: () => cleared++ }}>
          <label>
            Busca
            <input type="search" />
          </label>
        </FilterGrid>,
      ),
    );
    const button = host.querySelector<HTMLButtonElement>('[aria-label="Limpar filtros"]')!;
    expect(button.type).toBe("button");
    await React.act(() => button.click());
    expect(cleared).toBe(1);
  } finally {
    await React.act(() => root.unmount());
  }
});
it("reserves dense-panel action width exclusively from Search", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await React.act(() =>
      root.render(
        <FilterGrid clearFilters={{ active: true, onClear: () => {} }}>
          <label>
            Busca
            <input type="search" />
          </label>
          {Array.from({ length: 5 }, (_, i) => (
            <label key={i}>
              Filtro
              <select />
            </label>
          ))}
        </FilterGrid>,
      ),
    );
    expect(host.querySelector("[data-filter-search-clear]")?.textContent).toBe("Busca");
    expect(host.querySelector("[data-filter-last]")).toBeNull();
    expect(host.querySelector("[data-filter-search-action]")).not.toBeNull();
  } finally {
    await React.act(() => root.unmount());
  }
});

it("centers the clear action on the control rather than its labeled field on desktop/tablet", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const rect = (top: number, height: number) => ({
    top,
    bottom: top + height,
    left: 0,
    right: 300,
    width: 300,
    height,
    x: 0,
    y: top,
    toJSON() {},
  });
  const measure = vi
    .spyOn(HTMLElement.prototype, "getBoundingClientRect")
    .mockImplementation(function (this: HTMLElement) {
      return this.tagName === "SELECT" ? rect(30, 36) : rect(10, 64);
    });
  try {
    await React.act(() =>
      root.render(
        <FilterGrid clearFilters={{ active: true, onClear: () => {} }}>
          <label>
            Situação
            <select />
          </label>
        </FilterGrid>,
      ),
    );
    const action = host.querySelector<HTMLElement>("[data-filter-action]")!;
    Object.defineProperty(action, "offsetHeight", { value: 40, configurable: true });
    await React.act(() => window.dispatchEvent(new Event("resize")));
    expect(parseFloat(action.style.top)).toBe(18);
  } finally {
    await React.act(() => root.unmount());
    measure.mockRestore();
  }
});
