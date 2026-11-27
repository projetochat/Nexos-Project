// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { it, expect, vi, beforeEach, afterEach } from "vitest";
const state = vi.hoisted(() => ({
  configure: true,
  api: { resources: vi.fn(), deleteVehicle: vi.fn() },
}));
vi.mock("./api", () => ({
  telemetryManagementApi: state.api,
  telemetryLookup: async () => ({
    items: [{ id: "customer-a", name: "Cliente A" }],
    total: 1,
    page: 1,
    selected: null,
  }),
}));
vi.mock("./access", () => ({
  useTelemetryAccess: () => ({
    allowed: true,
    pending: false,
    key: "tenant-a:user-a",
    user: {
      permissions: state.configure ? ["telemetry.read", "telemetry.configure"] : ["telemetry.read"],
    },
  }),
}));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("./vehicle-avatar", () => ({ VehicleAvatar: () => <span aria-label="Foto do veículo" /> }));
vi.mock("./resources", () => ({
  ResourceForm: ({
    record,
    initialData,
    readOnly,
  }: import("react").ComponentProps<
    typeof import("@/modules/telemetry/resources").ResourceForm
  >) => (
    <div role="dialog" data-read-only={String(readOnly)}>
      {record ? "Registro existente" : "Novo registro"}
      <pre>{JSON.stringify(initialData)}</pre>
    </div>
  ),
}));
import { VehiclesWorkspace } from "./vehicles-workspace";
import { vehicleDuplicateDraft } from "@/modules/telemetry/vehicle-duplicate-draft";
const row = {
  id: "vehicle-a",
  name: "",
  tenantId: "tenant-a",
  identification: "ABC1234",
  revision: 3,
  category: "moto",
  customerId: "customer-a",
  customerName: "Cliente A",
  active: true,
  integrationId: "source-a",
  externalId: "external-a",
  chassis: "sensitive-chassis",
  tracker: "unique-tracker",
  hasPhoto: true,
};
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: ReturnType<typeof createRoot>, qc: QueryClient;
beforeEach(() => {
  state.configure = true;
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  state.api.resources.mockResolvedValue({ items: [row], total: 1, page: 1, pageSize: 25 });
  state.api.deleteVehicle.mockResolvedValue({ id: row.id, deleted: true, revision: 4 });
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => {
  React.act(() => root.unmount());
  qc.clear();
  document.body.innerHTML = "";
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});
async function setup() {
  await React.act(async () => {
    root.render(
      <QueryClientProvider client={qc}>
        <VehiclesWorkspace />
      </QueryClientProvider>,
    );
    await new Promise((r) => setTimeout(r, 30));
  });
  await React.act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });
}
async function click(label: string) {
  await React.act(async () =>
    document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!.click(),
  );
}
it("uses count, table footer, page size, both presentations and all four actions", async () => {
  await setup();
  expect(document.body.textContent).toContain("1 registro.");
  expect(document.body.textContent).toContain("Mostrando 1 de 1");
  for (const label of ["Visualizar", "Duplicar", "Editar", "Excluir"])
    expect(document.querySelector(`button[aria-label="${label} ABC1234"]`)).not.toBeNull();
  expect(document.querySelector('select[aria-label="Itens por página"]')).not.toBeNull();
  await click("Apresentação em cards");
  expect(document.querySelector("table")).toBeNull();
  expect(document.body.textContent).toContain("Cliente: Cliente A");
  await click("Apresentação em lista");
  expect(document.querySelector("table")).not.toBeNull();
});
it("does not expose modifying actions without configure permission", async () => {
  state.configure = false;
  await setup();
  expect(document.querySelector('button[aria-label="Visualizar ABC1234"]')).not.toBeNull();
  for (const label of ["Duplicar", "Editar", "Excluir"])
    expect(document.querySelector(`button[aria-label="${label} ABC1234"]`)).toBeNull();
});
it("opens view read-only and duplicate as an unsaved new record", async () => {
  await setup();
  await click("Duplicar ABC1234");
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Novo registro");
  expect(state.api.deleteVehicle).not.toHaveBeenCalled();
});
it("does not copy unique or protected vehicle data into duplication", () => {
  const draft = vehicleDuplicateDraft(row);
  expect(draft).toMatchObject({
    identification: "",
    customerId: "customer-a",
    category: "moto",
    tracker: "",
    chassis: "",
  });
  for (const key of ["id", "revision", "tenantId", "integrationId", "externalId", "hasPhoto"])
    expect(draft).not.toHaveProperty(key);
});
it("requires confirmation before deleting with the displayed revision", async () => {
  await setup();
  await click("Excluir ABC1234");
  expect(state.api.deleteVehicle).not.toHaveBeenCalled();
  const confirm = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (x) => x.textContent?.trim() === "Excluir",
  )!;
  await React.act(async () => confirm.click());
  expect(state.api.deleteVehicle).toHaveBeenCalledWith("vehicle-a", 3);
});
it("requests the selected server page size rather than truncating a fetched page", async () => {
  await setup();
  const select = document.querySelector<HTMLSelectElement>(
    'select[aria-label="Itens por página"]',
  )!;
  await React.act(() => {
    select.value = "50";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(state.api.resources.mock.calls.at(-1)?.[4]).toBe(50);
});

it("filters on the server before pagination and clears category with the panel action", async () => {
  await setup();
  const select = document.querySelector<HTMLSelectElement>('select[aria-label="Categoria"]')!;
  await React.act(() => {
    select.value = "moto";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(state.api.resources.mock.calls.at(-1)?.[6]).toEqual({ category: "moto", customerId: "" });
  await click("Limpar filtros");
  expect(state.api.resources.mock.calls.at(-1)?.[6]).toEqual({ category: "", customerId: "" });
  expect(document.querySelector('button[aria-label="Limpar filtros"]')).toBeNull();
});
