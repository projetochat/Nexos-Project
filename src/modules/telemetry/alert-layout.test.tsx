// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { it, expect, vi, beforeEach, afterEach } from "vitest";
const state = vi.hoisted(() => ({
  permissions: ["telemetry.read", "telemetry.ingest"],
  list: vi.fn(),
  detail: vi.fn(),
}));
vi.mock("@/lib/unified-session-runtime", () => ({
  usePresentedSession: (select: TestSessionSelector) =>
    select({ user: { id: "u", empresaId: "t", permissions: state.permissions } }),
}));
vi.mock("./api", () => ({
  telemetryApi: { list: state.list, detail: state.detail },
  telemetryManagementApi: { references: async () => ({}) },
}));
vi.mock("./lookup", () => ({
  TelemetryLookup: ({
    label,
  }: import("react").ComponentProps<
    typeof import("@/modules/telemetry/lookup").TelemetryLookup
  >) => <input aria-label={label} role="combobox" />,
}));
vi.mock("./record-modal", () => ({ RecordOccurrenceModal: () => null }));
import { TelemetryPage } from "./page";
const item = {
  id: "a",
  name: "Alerta de teste",
  externalEventId: "e",
  customerName: "Cliente A",
  plate: "ABC-1234",
  severity: "alert",
  status: "new",
  occurredAt: "2026-11-13T12:00:00Z",
};
let root: ReturnType<typeof createRoot>, qc: QueryClient;
beforeEach(() => {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: vi.fn((query: string) => ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  state.permissions = ["telemetry.read", "telemetry.ingest"];
  state.list.mockResolvedValue({
    items: [item],
    total: 60,
    summary: { total: 60, statuses: { new: 60 } },
  });
  state.detail.mockResolvedValue({ ...item, timeline: [] });
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => {
  React.act(() => root.unmount());
  qc.clear();
  document.body.innerHTML = "";
  vi.clearAllMocks();
});
async function setup() {
  await React.act(async () => {
    root.render(
      <QueryClientProvider client={qc}>
        <TelemetryPage licensed />
      </QueryClientProvider>,
    );
    await new Promise((r) => setTimeout(r, 20));
  });
  await React.act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
}
it("keeps clear filters hidden until a filter is applied, then hides it after clearing", async () => {
  await setup();
  expect(document.querySelector('[aria-label="Limpar filtros"]')).toBeNull();
  const field = document.querySelector<HTMLInputElement>(
    'input[placeholder^="Buscar por cliente"]',
  )!;
  await React.act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, "busca");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const clear = document.querySelector<HTMLButtonElement>('[aria-label="Limpar filtros"]')!;
  expect(clear.textContent).toBe("");
  await React.act(() => clear.click());
  expect(document.querySelector('[aria-label="Limpar filtros"]')).toBeNull();
});
it("switches real occurrences between list and cards, preserving view action and server pagination", async () => {
  await setup();
  expect(document.querySelector("table")).not.toBeNull();
  expect(document.body.textContent).toContain("Mostrando 1 de 60");
  await React.act(() =>
    document.querySelector<HTMLButtonElement>('[aria-label="Apresentação em cards"]')!.click(),
  );
  expect(document.querySelector("table")).toBeNull();
  expect(document.body.textContent).toContain("Cliente A");
  const size = document.querySelector<HTMLSelectElement>(
    '[aria-label="Itens por página de alertas"]',
  )!;
  await React.act(() => {
    size.value = "50";
    size.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(state.list.mock.calls.at(-1)?.[3]).toBe(50);
  await React.act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
  await React.act(() =>
    document
      .querySelector<HTMLButtonElement>('[aria-label="Visualizar ocorrência Alerta de teste"]')!
      .click(),
  );
  expect(state.detail).toHaveBeenCalledWith("a", expect.anything());
  expect(document.querySelector('[role="dialog"]')).not.toBeNull();
});
it("does not add unsupported occurrence duplication, edit or delete actions", async () => {
  state.permissions = ["telemetry.read"];
  await setup();
  for (const label of ["Excluir", "Duplicar", "Editar"])
    expect(document.querySelector(`button[aria-label^="${label}"]`)).toBeNull();
  expect(
    [...document.querySelectorAll("button")].some((x) =>
      x.textContent?.includes("Registrar ocorrência"),
    ),
  ).toBe(false);
});

it("uses the Chat dashboard period catalog before dates and an exclusive end boundary", async () => {
  await setup();
  const select = document.querySelector<HTMLSelectElement>('[aria-label="Período"]')!;
  expect([...select.options].map((x) => x.textContent)).toEqual([
    "Hoje",
    "Ontem",
    "Essa semana",
    "Semana passada",
    "Esse mês",
    "Mês passado",
    "Esse ano",
    "Ano passado",
    "Personalizado",
  ]);
  expect(select.value).toBe("today");
  const dates = document.querySelectorAll<HTMLInputElement>("input[type=date]");
  expect(dates[0].value).toBe(dates[1].value);
  expect(select.compareDocumentPosition(dates[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  await React.act(() => {
    select.value = "yesterday";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  const filters = state.list.mock.calls.at(-1)![0];
  expect(new Date(filters.to).getTime() - new Date(filters.from).getTime()).toBe(
    24 * 60 * 60 * 1000,
  );
  expect(dates[0].readOnly).toBe(true);
  await React.act(() =>
    document.querySelector<HTMLButtonElement>('[aria-label="Limpar filtros"]')!.click(),
  );
  expect(select.value).toBe("today");
  expect(dates[0].readOnly).toBe(true);
  expect(dates[0].value).toBe(dates[1].value);
});

it("hides pagination entirely when there are no records in either presentation", async () => {
  state.list.mockResolvedValue({
    items: [],
    total: 0,
    summary: { total: 0, statuses: { new: 0 } },
  });
  await setup();
  expect(document.body.textContent).toContain("Nenhuma ocorrência encontrada");
  expect(document.querySelector('[aria-label="Itens por página de alertas"]')).toBeNull();
  await React.act(() =>
    document.querySelector<HTMLButtonElement>('[aria-label="Apresentação em cards"]')!.click(),
  );
  expect(document.querySelector('[aria-label="Itens por página de alertas"]')).toBeNull();
});

// Session-hook mock accepts only the public identity fields exercised by this fixture.
type TestSessionSelector = (snapshot: {
  user: {
    id?: string;
    empresaId?: string;
    roleKey?: string;
    permissions?: string[];
    [key: string]: unknown;
  } | null;
  hydrated?: boolean;
}) => unknown;
