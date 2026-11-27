// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, afterEach, it, expect, vi } from "vitest";
const api = vi.hoisted(() => ({
  dashboard: vi.fn(),
  details: vi.fn(),
  permissions: ["tickets.read", "tickets.dashboard.read", "tickets.dashboard.configure"],
  configuration: vi.fn(),
  save: vi.fn(),
  guard: vi.fn(),
}));
vi.mock("@/lib/trixus-api", () => ({
  crmApi: {
    listCustomers: vi.fn(async () => ({ items: [] })),
    listCustomerBranches: vi.fn(async () => []),
  },
  organizationApi: { listDepartments: vi.fn(async () => []) },
  ticketApi: {
    dashboard: api.dashboard,
    dashboardDetails: api.details,
    dashboardConfiguration: api.configuration,
    saveDashboardConfiguration: api.save,
  },
}));
vi.mock("@/lib/unified-session-runtime", () => ({
  usePresentedSession: (select: (s: unknown) => unknown) =>
    select({
      user: {
        permissions: api.permissions,
      },
    }),
}));
vi.mock("./session-boundary", () => ({
  useTicketWorkspaceScope: () => "synthetic-scope",
  assertTicketWorkspaceScope: api.guard,
}));
vi.mock("@/components/app-shell", () => ({
  PageContainer: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    search,
    children,
    ...props
  }: {
    to: string;
    search?: { ticketId?: string };
    children: React.ReactNode;
  }) => (
    <a href={search?.ticketId ? `${to}?ticketId=${search.ticketId}` : to} {...props}>
      {children}
    </a>
  ),
}));
import { TicketsDashboard } from "./dashboard";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: ReturnType<typeof createRoot>;
let host: HTMLDivElement;
let client: QueryClient;
beforeEach(() => {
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
  api.dashboard.mockReset();
  api.details.mockReset();
  api.permissions = ["tickets.read", "tickets.dashboard.read", "tickets.dashboard.configure"];
  api.configuration.mockReset();
  api.save.mockReset();
  api.guard.mockClear();
  api.dashboard.mockResolvedValue({
    summary: { total: 1, counts: { ABERTO: 1 } },
    categories: ["SUPORTE", "DEV", "FINANCEIRO", "OPERACIONAL"].map((category) => ({
      category,
      total: category === "SUPORTE" ? 1 : 0,
      counts: {},
    })),
    recent: {
      items: [
        {
          id: "synthetic-ticket",
          protocol: "CH-001",
          title: "Chamado de teste",
          department: { name: "Suporte" },
          createdAt: "2026-11-01T12:00:00Z",
        },
      ],
    },
  });
  api.configuration.mockResolvedValue({
    revision: 0,
    widgets: Object.fromEntries(
      [
        "total",
        "open",
        "inProgress",
        "awaitingValidation",
        "completed",
        "devAwaitingApproval",
        "rejected",
        "canceled",
        "byStatus",
        "byCategory",
        "completion",
        "recent",
      ].map((id) => [id, true]),
    ),
    canConfigure: true,
  });
  api.save.mockImplementation(async (widgets) => ({ revision: 1, widgets, canConfigure: true }));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(async () => {
  await React.act(async () => root.unmount());
  client.clear();
  host.remove();
});
async function render() {
  await React.act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <TicketsDashboard navigation={<nav>Abas</nav>} />
      </QueryClientProvider>,
    );
    await new Promise((r) => setTimeout(r, 25));
  });
  await React.act(async () => {
    await new Promise((r) => setTimeout(r, 25));
  });
}
it("uses complete aggregates, scopes requests and places tabs between title and filters", async () => {
  await render();
  expect(api.dashboard).toHaveBeenCalledTimes(1);
  expect(api.configuration).toHaveBeenCalledTimes(1);
  expect(api.guard).toHaveBeenCalledWith("synthetic-scope");
  const range = api.dashboard.mock.calls[0][0];
  expect(new Date(range.createdFrom).getDate()).toBe(new Date().getDate());
  expect(new Date(range.createdFrom).getHours()).toBe(0);
  expect(new Date(range.createdTo).getDate()).toBe(new Date().getDate());
  expect(new Date(range.createdTo).getMilliseconds()).toBe(999);
  expect(host.textContent).toContain("Chamados por situação");
  expect(host.textContent).toContain("Suporte × DEV");
  expect(host.querySelector('a[href="/chamados?ticketId=synthetic-ticket"]')).not.toBeNull();
  expect(
    host.querySelector("h1")!.compareDocumentPosition(host.querySelector("nav")!) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(
    host
      .querySelector("nav")!
      .compareDocumentPosition(host.querySelector('select[aria-label="Período"]')!) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});
it("shows a real empty state instead of demonstration values", async () => {
  api.dashboard.mockResolvedValue({
    summary: { total: 0, counts: {} },
    categories: ["SUPORTE", "DEV", "FINANCEIRO", "OPERACIONAL"].map((category) => ({
      category,
      total: 0,
      counts: {},
    })),
    recent: { items: [] },
  });
  await render();
  expect(host.textContent).toContain("Nenhum chamado criado neste período");
  expect(host.textContent).not.toContain("CH-001");
});
it("shows an error without replacing failed aggregates with zeros", async () => {
  api.dashboard.mockRejectedValue(Error("synthetic-network-error"));
  await render();
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("Não foi possível carregar");
  expect(host.textContent).not.toContain("Nenhum chamado criado");
});

it("persists selected widgets with the loaded revision", async () => {
  await render();
  await React.act(async () => {
    (host.querySelector('[aria-label="Config. Dashboard"]') as HTMLButtonElement).click();
  });
  const dialog = document.querySelector('[role="dialog"]')!;
  await React.act(async () => {
    (dialog.querySelector('[aria-label="Exibir Chamados recentes"]') as HTMLButtonElement).click();
  });
  await React.act(async () => {
    (
      [...dialog.querySelectorAll("button")].find(
        (x) => x.textContent === "Salvar alterações",
      ) as HTMLButtonElement
    ).click();
    await new Promise((r) => setTimeout(r, 10));
  });
  expect(api.save).toHaveBeenCalledWith(
    expect.objectContaining({ recent: false }),
    0,
    expect.arrayContaining([expect.objectContaining({ id: "recent", visible: false })]),
  );
  expect(host.querySelector("table")).toBeNull();
});
it("hides configuration controls for a read-only profile", async () => {
  api.configuration.mockResolvedValue({ revision: 0, widgets: {}, canConfigure: false });
  await render();
  expect(host.querySelector('[aria-label="Config. Dashboard"]')).toBeNull();
});

it("includes create, drag and card actions, and persists a newly created component", async () => {
  api.save.mockImplementation(async (widgets, revision, components) => ({
    revision: revision + 1,
    widgets,
    components,
    canConfigure: true,
  }));
  await render();
  await React.act(() =>
    host.querySelector<HTMLButtonElement>('[aria-label="Config. Dashboard"]')!.click(),
  );
  let dialog = document.querySelector('[role="dialog"]')!;
  expect(dialog.textContent).toContain("Config. Dashboard - Chamados");
  const card = dialog.querySelector('[data-dashboard-component-id="total"]')!;
  expect(card.getAttribute("draggable")).toBe("true");
  expect(card.querySelector('[aria-label="Duplicar Total de chamados"]')).not.toBeNull();
  expect(card.querySelector('[aria-label="Editar Total de chamados"]')).not.toBeNull();
  await React.act(() =>
    [...dialog.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent?.trim() === "Novo componente")!
      .click(),
  );
  dialog = document.querySelector('[role="dialog"]')!;
  expect(dialog.textContent).toContain("Configurar Componente");
  await React.act(() =>
    [...dialog.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent?.trim() === "Salvar")!
      .click(),
  );
  expect(api.save).not.toHaveBeenCalled();
  dialog = document.querySelector('[role="dialog"]')!;
  await React.act(async () => {
    [...dialog.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent?.trim() === "Salvar alterações")!
      .click();
    await new Promise((r) => setTimeout(r, 10));
  });
  expect(api.save).toHaveBeenCalledWith(
    expect.any(Object),
    0,
    expect.arrayContaining([
      expect.objectContaining({ title: "Novo componente", groupBy: "total", visible: true }),
    ]),
  );
  expect(host.textContent).toContain("Novo componente");
});

it("protects predefined dates and enables custom intervals", async () => {
  await render();
  const period = host.querySelector<HTMLSelectElement>('select[aria-label="Período"]')!;
  const dates = Array.from(host.querySelectorAll<HTMLInputElement>('input[type="date"]'));
  expect(period.value).toBe("today");
  expect(dates).toHaveLength(2);
  expect(dates.every((date) => date.readOnly)).toBe(true);
  await React.act(() => {
    period.value = "custom";
    period.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(dates.every((date) => !date.readOnly)).toBe(true);
});

it("applies ticket type to the same bounded dashboard query", async () => {
  await React.act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <TicketsDashboard navigation={null} />
      </QueryClientProvider>,
    ),
  );
  const type = host.querySelector<HTMLSelectElement>("select")!;
  await React.act(async () => {
    type.value = "DEV";
    type.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(api.dashboard.mock.calls.at(-1)?.[0]).toMatchObject({
    category: "DEV",
    createdFrom: expect.any(String),
    createdTo: expect.any(String),
  });
  expect(host.textContent).toContain("Filial");
  expect(host.textContent).toContain("Departamento");
});

it("removes warm drill details when record access is revoked while keeping aggregate access", async () => {
  const aggregate = await api.dashboard();
  api.dashboard.mockResolvedValue({ ...aggregate, drillDownSupported: true });
  api.details.mockResolvedValue({
    items: [{ id: "detail-ticket", protocol: "CH-DETAIL", title: "Detalhe restrito" }],
    total: 1,
    page: 1,
    pageSize: 25,
    hasNext: false,
  });
  await render();
  const open = Array.from(host.querySelectorAll("button")).find(
    (button) => button.textContent === "Abertos",
  );
  expect(open).toBeTruthy();
  await React.act(async () => {
    open!.click();
    await new Promise((resolve) => setTimeout(resolve, 25));
  });
  await React.act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 25));
  });
  expect(document.body.textContent).toContain("Detalhe restrito");
  api.permissions = ["tickets.dashboard.read", "tickets.dashboard.configure"];
  await render();
  expect(document.body.textContent).not.toContain("Detalhe restrito");
  expect(document.querySelector('[role="dialog"]')).toBeNull();
});
