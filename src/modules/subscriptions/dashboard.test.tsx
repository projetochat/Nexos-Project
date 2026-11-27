// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { it, expect, vi, afterEach } from "vitest";
const api = vi.hoisted(() => ({ dashboard: vi.fn(), configuration: vi.fn(), save: vi.fn() }));
vi.mock("./api", () => ({
  subscriptionsApi: {
    dashboard: api.dashboard,
    dashboardConfiguration: api.configuration,
    saveDashboardConfiguration: api.save,
  },
}));
vi.mock("@/lib/unified-session-runtime", () => ({
  usePresentedSession: (select: TestSessionSelector) =>
    select({ user: { empresaId: "tenant", id: "user" } }),
  captureUnifiedSessionRequestGuard: () => () => {},
}));
vi.mock("@/components/app-shell", () => ({
  PageContainer: ({ children }: import("react").PropsWithChildren) => <main>{children}</main>,
}));
vi.mock("@/components/dashboard-component-renderer", () => ({
  DashboardComponentRenderer: ({ title }: { title: string }) => <div>{title}</div>,
}));
vi.mock("@/components/dashboard-editor-modal", () => ({
  DashboardEditorModal: ({
    open,
    title,
  }: import("react").ComponentProps<
    typeof import("@/components/dashboard-editor-modal").DashboardEditorModal
  >) => (open ? <div role="dialog">{title}</div> : null),
}));
import { SubscriptionsDashboard } from "./dashboard";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: ReturnType<typeof createRoot> | undefined;
let client: QueryClient;
afterEach(() => {
  if (root) React.act(() => root!.unmount());
  root = undefined;
  client?.clear();
  document.body.innerHTML = "";
  vi.resetAllMocks();
});
async function render(canConfigure = true, fail = false) {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  api.configuration.mockResolvedValue({ revision: 0, components: null, canConfigure });
  if (fail) api.dashboard.mockRejectedValue(new Error("unavailable"));
  else
    api.dashboard.mockResolvedValue({
      currency: "BRL",
      period: "2026-11",
      referenceBasis: "competencia",
      productsActive: 3,
      plansActive: 2,
      contractsActive: 1,
      contractsByStatus: [],
      invoicesByStatus: [],
      totals: {
        invoicedCents: 106000,
        paidCents: 40000,
        outstandingCents: 66000,
        overdueCents: 16000,
      },
    });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await React.act(async () => {
    root!.render(
      <QueryClientProvider client={client}>
        <SubscriptionsDashboard navigation={<nav>Assinaturas</nav>} />
      </QueryClientProvider>,
    );
    await new Promise((r) => setTimeout(r, 30));
  });
  await React.act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
  return host;
}
it("apresenta indicadores reais, botão sem sufixo e título do modal com Assinaturas", async () => {
  const host = await render();
  expect(host.textContent).toContain("Faturado na competência");
  expect(host.textContent?.replace(/\s/g, "")).toContain("1.060,00");
  expect(host.textContent).not.toContain("R$");
  const button = host.querySelector<HTMLButtonElement>('[aria-label="Config. Dashboard"]');
  expect(button).not.toBeNull();
  await React.act(async () => button!.click());
  expect(host.querySelector('[role="dialog"]')?.textContent).toBe(
    "Config. Dashboard - Assinaturas",
  );
  expect(api.dashboard).toHaveBeenCalledWith(
    undefined,
    "BRL",
    expect.objectContaining({ from: expect.any(String), to: expect.any(String) }),
  );
});
it("não oferece configuração para leitor e distingue indisponibilidade de total zero", async () => {
  const host = await render(false, true);
  expect(host.querySelector('[aria-label="Config. Dashboard"]')).toBeNull();
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("Não foi possível carregar");
  expect(host.textContent).not.toContain("Faturado na competência");
});

it("every native indicator includes its own lateral icon while preserving all seven metrics", async () => {
  const host = await render();
  const symbols = [...host.querySelectorAll(".indicator-symbol")];
  expect(symbols).toHaveLength(7);
  expect(
    symbols.every(
      (symbol) => symbol.getAttribute("aria-hidden") === "true" && symbol.querySelector("svg"),
    ),
  ).toBe(true);
  for (const icon of [
    "package",
    "clipboard-pen",
    "credit-card",
    "receipt",
    "banknote",
    "wallet",
    "clock3",
  ])
    expect(host.querySelector(`.lucide-${icon}`)).not.toBeNull();
  expect(host.textContent).toContain("Situação atual");
  expect(host.textContent).toContain("Competência 2026-11");
});

it("substitui competência/moeda por plano e intervalo de datas iniciado em Hoje", async () => {
  const host = await render();
  const labels = [...host.querySelectorAll("label")].map((e) => e.textContent);
  expect(labels.join(" ")).toContain("Plano");
  expect(labels.join(" ")).not.toContain("Moeda");
  expect(labels.join(" ")).not.toContain("Competência");
  expect(host.querySelector('select[aria-label="Período"]')?.getAttribute("aria-label")).toBe(
    "Período",
  );
  expect(api.dashboard.mock.calls[0]).toEqual([
    undefined,
    "BRL",
    {
      planId: undefined,
      productId: undefined,
      from: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      to: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    },
  ]);
  expect(host.textContent).not.toContain("Cadastros na situação atual.");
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
