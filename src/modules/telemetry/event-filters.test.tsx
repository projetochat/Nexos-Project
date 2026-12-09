// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { it, expect, vi, afterEach } from "vitest";
const api = vi.hoisted(() => ({
  resources: vi.fn(async (..._args: unknown[]) => ({
    items: [] as Array<Record<string, unknown>>,
    total: 0,
    page: 1,
    pageSize: 25,
  })),
  references: vi.fn(async () => ({})),
  save: vi.fn(),
}));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("./api", () => ({ telemetryManagementApi: api }));
vi.mock("./access", () => ({
  useTelemetryAccess: () => ({
    allowed: true,
    key: "tenant-a",
    user: { permissions: ["telemetry.read"] },
  }),
}));
vi.mock("./lookup", () => ({
  TelemetryLookup: ({
    label,
    value,
    onChange,
  }: import("react").ComponentProps<
    typeof import("@/modules/telemetry/lookup").TelemetryLookup
  >) => (
    <label>
      {label}
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Todas</option>
        <option value={label === "Categoria" ? "Energia" : "origin-a"}>Opção</option>
      </select>
    </label>
  ),
}));
import { TelemetryResources } from "./resources";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: ReturnType<typeof createRoot>, client: QueryClient;
afterEach(() => {
  React.act(() => root?.unmount());
  client?.clear();
  document.body.innerHTML = "";
  vi.clearAllMocks();
});
it("sends selected event filters and clears them without writing", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await React.act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <TelemetryResources kind="rules" embedded />
      </QueryClientProvider>,
    );
    await new Promise((r) => setTimeout(r, 30));
  });
  expect(document.querySelector('[aria-label="Limpar filtros"]')).toBeNull();
  for (const [label, value] of [
    ["Plataforma de origem", "origin-a"],
    ["Categoria", "Energia"],
    ["Classificação", "urgent"],
  ]) {
    const select =
      document.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`) ??
      [...document.querySelectorAll("select")].find((x) =>
        x.closest("label")?.textContent?.includes(label),
      )!;
    await React.act(() => {
      select.value = value;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
  }
  expect(api.resources.mock.calls.at(-1)?.[6]).toEqual({
    integrationId: "origin-a",
    category: "Energia",
    severity: "urgent",
  });
  await React.act(() =>
    document.querySelector<HTMLButtonElement>('[aria-label="Limpar filtros"]')!.click(),
  );
  expect(api.resources.mock.calls.at(-1)?.[6]).toEqual({
    integrationId: "",
    category: "",
    severity: "",
  });
  expect(api.save).not.toHaveBeenCalled();
});

it("returns to the last valid page when the filtered total shrinks after refresh", async () => {
  let total = 26;
  api.resources.mockImplementation(async (...args: unknown[]) => ({
    items:
      args[2] === 2 && total === 25
        ? []
        : [{ id: "event-a", name: "Evento A", active: true, severity: "normal", revision: 1 }],
    total,
    page: Number(args[2] ?? 1),
    pageSize: 25,
  }));
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await React.act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <TelemetryResources kind="rules" embedded />
      </QueryClientProvider>,
    );
    await new Promise((r) => setTimeout(r, 30));
  });
  await React.act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });
  await React.act(async () => {
    document.querySelector<HTMLButtonElement>('[aria-label="Próxima página de eventos"]')!.click();
    await new Promise((r) => setTimeout(r, 30));
  });
  expect(api.resources.mock.calls.at(-1)?.[2]).toBe(2);
  total = 25;
  await React.act(async () => {
    await client.invalidateQueries({ queryKey: ["telemetry-resources"] });
    await new Promise((r) => setTimeout(r, 30));
  });
  expect(api.resources.mock.calls.at(-1)?.[2]).toBe(1);
  expect(host.textContent).not.toContain("2 / 1");
  expect(api.save).not.toHaveBeenCalled();
});

it("does not render search or event filters in Integrations", async () => {
  api.resources.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 25 });
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await React.act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <TelemetryResources kind="integrations" embedded />
      </QueryClientProvider>,
    );
    await new Promise((r) => setTimeout(r, 30));
  });
  expect(host.querySelector("input")).toBeNull();
  expect(host.querySelector("select")).toBeNull();
  expect(host.querySelector('[aria-label="Limpar filtros"]')).toBeNull();
  expect(api.resources.mock.calls.at(-1)?.[0]).toBe("integrations");
});

it("shows integrations beyond the first server page without a pagination footer", async () => {
  api.resources.mockImplementation(async (...args: unknown[]) => ({
    items:
      Number(args[2]) === 3
        ? [
            {
              id: "integration-last",
              name: "Integração final",
              active: true,
              revision: 1,
              provider: "getrak",
            },
          ]
        : Array.from({ length: 50 }, (_, index) => ({
            id: `integration-${args[2]}-${index}`,
            name: `Integração ${args[2]}-${index}`,
            active: true,
            revision: 1,
            provider: "getrak",
          })),
    total: 101,
    page: Number(args[2]),
    pageSize: 50,
  }));
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await React.act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <TelemetryResources kind="integrations" embedded />
      </QueryClientProvider>,
    );
    await new Promise((r) => setTimeout(r, 30));
  });
  await React.act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });
  expect(host.textContent).toContain("Integração final");
  expect(host.textContent).not.toContain("Mostrando");
  expect(host.querySelector('[aria-label^="Próxima página"]')).toBeNull();
  expect(api.resources.mock.calls.map((call) => call[2])).toEqual([1, 2, 3]);
  expect(api.save).not.toHaveBeenCalled();
});

it("keeps cached integrations on remount and refreshes only on explicit request", async () => {
  api.resources.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 100 });
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const render = () =>
    root.render(
      <QueryClientProvider client={client}>
        <TelemetryResources kind="integrations" embedded />
      </QueryClientProvider>,
    );
  await React.act(async () => {
    render();
    await new Promise((r) => setTimeout(r, 30));
  });
  await React.act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });
  expect(api.resources).toHaveBeenCalledTimes(1);
  await React.act(() => root.unmount());
  root = createRoot(host);
  await React.act(async () => {
    render();
    await new Promise((r) => setTimeout(r, 30));
  });
  expect(api.resources).toHaveBeenCalledTimes(1);
  const options = client.getQueryCache().find({ queryKey: ["telemetry-resources"], exact: false })!
    .options as import("@tanstack/react-query").UseQueryOptions;
  expect(options.refetchOnWindowFocus).toBe(false);
  expect(options.refetchOnReconnect).toBe(false);
  expect(options.refetchInterval).toBe(false);
  await React.act(async () => {
    const button = [...host.querySelectorAll<HTMLButtonElement>("button")].find((x) =>
      x.textContent?.includes("Atualizar"),
    );
    expect(button).toBeDefined();
    button!.click();
    await new Promise((r) => setTimeout(r, 550));
  });
  expect(api.resources).toHaveBeenCalledTimes(2);
  expect(api.save).not.toHaveBeenCalled();
});
