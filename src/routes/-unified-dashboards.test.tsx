// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({
  ticketsEnabled: true,
  telemetryEnabled: true,
  pending: false,
  error: false,
  subscriptionsEnabled: true,
  dashboard: "admin",
  permissions: [] as string[],
  navigate: vi.fn(),
}));
vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  useNavigate: () => state.navigate,
  createFileRoute: () => (options: unknown) => ({
    options,
    useSearch: () => ({ dashboard: state.dashboard }),
    useNavigate: () => state.navigate,
  }),
}));
vi.mock("@/lib/unified-session-runtime", () => ({
  usePresentedSession: (select: (s: unknown) => unknown) =>
    select({ user: { permissions: state.permissions, roleKey: "tenant_admin" } }),
}));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  PageContainer: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("./admin.index", () => ({
  CentralDashboard: ({ navigation }: { navigation?: React.ReactNode }) => (
    <div>{navigation}Admin dashboard content</div>
  ),
}));
vi.mock("@/hooks/use-tenant-entitlements", () => ({
  useTenantEntitlements: () => ({
    data: { features: { tickets: state.ticketsEnabled } },
    isError: state.error,
    isPending: state.pending,
  }),
  tenantModules: () => ({
    telemetry: state.telemetryEnabled,
    chat: true,
    tickets: state.ticketsEnabled,
    subscriptions: state.subscriptionsEnabled,
  }),
}));
vi.mock("@/modules/tickets/dashboard", () => ({
  TicketsDashboard: ({ navigation }: { navigation: React.ReactNode }) => (
    <div>{navigation}Tickets dashboard content</div>
  ),
}));
vi.mock("@/modules/subscriptions/dashboard", () => ({
  SubscriptionsDashboard: ({ navigation }: { navigation: React.ReactNode }) => (
    <div>{navigation}Subscription dashboard content</div>
  ),
}));
vi.mock("@/modules/telemetry/dashboard", () => ({
  TelemetryDashboard: ({ navigation }: { navigation: React.ReactNode }) => (
    <div>{navigation}Telemetry dashboard content</div>
  ),
}));
import { Route, DashboardHubView } from "./index";
const Hub = (Route as unknown as { options: { component: React.ComponentType } }).options.component;
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const roots: ReturnType<typeof createRoot>[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) React.act(() => root.unmount());
  document.body.innerHTML = "";
  state.navigate.mockClear();
  state.ticketsEnabled = true;
  state.subscriptionsEnabled = true;
  state.dashboard = "admin";
  state.pending = false;
  state.error = false;
  state.telemetryEnabled = true;
});
async function render(
  permissions: string[],
  fixedDashboard?: "admin" | "chat" | "tickets" | "subscriptions",
) {
  await (Hub as React.ComponentType & { preload?: () => Promise<unknown> }).preload?.();
  state.permissions = permissions;
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);
  await React.act(async () => {
    root.render(
      fixedDashboard ? <DashboardHubView search={{}} fixedDashboard={fixedDashboard} /> : <Hub />,
    );
  });
  return host;
}
it("unifies Chat and Admin tabs and changes only the selection on the root route", async () => {
  const host = await render(["dashboard.read", "central.access", "platform.dashboard.read"]);
  expect(host.querySelectorAll('[role="tab"]')).toHaveLength(2);
  expect(host.textContent).toContain("Admin dashboard content");
  React.act(() => (host.querySelector("#tab-dashboard-chat") as HTMLButtonElement).click());
  expect(state.navigate).toHaveBeenCalledWith({ to: "/dashboard-chat", search: {} });
});
it("allows an Admin-only profile without mounting the Chat dashboard", async () => {
  const host = await render(["central.access", "platform.dashboard.read"]);
  expect(host.querySelector('[role="tablist"]')).toBeNull();
  expect(host.textContent).toContain("Admin dashboard content");
});
it("does not render or expose Admin without its explicit Central grant", async () => {
  const host = await render(["platform.dashboard.read"]);
  expect(host.querySelector('[role="tab"]')).toBeNull();
  expect(host.textContent).not.toContain("Admin dashboard content");
});

it("shows the tickets dashboard for a ticket-only profile with its module enabled", async () => {
  state.dashboard = "tickets";
  const host = await render(["tickets.dashboard.read"]);
  expect(host.querySelector('[role="tablist"]')).toBeNull();
  expect(host.textContent).toContain("Tickets dashboard content");
});
it("does not expose tickets when the module is disabled even with its permission", async () => {
  state.dashboard = "tickets";
  state.ticketsEnabled = false;
  const host = await render(["tickets.dashboard.read"]);
  expect(host.querySelector("#tab-dashboard-tickets")).toBeNull();
  expect(host.textContent).not.toContain("Tickets dashboard content");
});

it("shows Assinaturas only with module and dashboard permission", async () => {
  state.dashboard = "subscriptions";
  let host = await render(["subscriptions.dashboard.read"]);
  expect(host.querySelector('[role="tablist"]')).toBeNull();
  expect(host.textContent).toContain("Subscription dashboard content");
  state.subscriptionsEnabled = false;
  host = await render(["subscriptions.dashboard.read"]);
  expect(host.querySelector("#tab-dashboard-subscriptions")).toBeNull();
  state.subscriptionsEnabled = true;
  host = await render(["subscriptions.products.read"]);
  expect(host.querySelector("#tab-dashboard-subscriptions")).toBeNull();
});

it("não faz fallback para Chat na rota Admin quando falta permissão específica", async () => {
  const host = await render(["central.access", "dashboard.read"], "admin");
  expect(host.textContent).toContain("Seu perfil não possui acesso");
  expect(host.textContent).not.toContain("Admin dashboard content");
});
it.each([
  ["tickets", "tickets.dashboard.read", "Tickets dashboard content"],
  ["subscriptions", "subscriptions.dashboard.read", "Subscription dashboard content"],
] as const)(
  "mantém a seleção fixa na rota %s e nega sem acesso",
  async (tab, permission, content) => {
    expect((await render([permission], tab)).textContent).toContain(content);
    const denied = await render(["dashboard.read"], tab);
    expect(denied.textContent).toContain("Seu perfil não possui acesso");
    expect(denied.textContent).not.toContain(content);
  },
);
it.each([
  ["admin", "/dashboard-admin"],
  ["chat", "/dashboard-chat"],
  ["tickets", "/dashboard-chamados"],
  ["subscriptions", "/dashboard-assinaturas"],
])("redireciona query legada %s mantendo filtros", (dashboard, to) => {
  const options = Route.options as unknown as {
    beforeLoad: (context: {
      search: { dashboard: string; period: string; tenantId: string };
    }) => void;
  };
  try {
    options.beforeLoad({ search: { dashboard, period: "month", tenantId: "tenant-filter" } });
    throw new Error("Redirect expected");
  } catch (redirect: unknown) {
    expect((redirect as { options: unknown }).options).toMatchObject({
      to,
      search: { period: "month", tenantId: "tenant-filter" },
      replace: true,
    });
  }
});

it("opens Admin before Chat on the root without an explicit selection", async () => {
  state.dashboard = undefined as never;
  const host = await render(["central.access", "platform.dashboard.read", "dashboard.read"]);
  expect(host.textContent).toContain("Admin dashboard content");
  expect(host.querySelector("#tab-dashboard-admin")?.getAttribute("aria-selected")).toBe("true");
});
it("opens the first licensed dashboard in visible order", async () => {
  state.dashboard = undefined as never;
  let host = await render([
    "tickets.dashboard.read",
    "telemetry.dashboard.read",
    "subscriptions.dashboard.read",
  ]);
  expect(host.textContent).toContain("Tickets dashboard content");
  host = await render(["telemetry.dashboard.read", "subscriptions.dashboard.read"]);
  expect(host.textContent).toContain("Telemetry dashboard content");
  state.telemetryEnabled = false;
  host = await render(["telemetry.dashboard.read", "subscriptions.dashboard.read"]);
  expect(host.textContent).toContain("Subscription dashboard content");
});
it("shows an empty landing without mounting dashboards for ungranted users", async () => {
  state.dashboard = undefined as never;
  const host = await render([]);
  expect(host.textContent).toContain("nenhum dashboard disponível");
  expect(host.querySelector('[role="tabpanel"]')).toBeNull();
});
it("waits for modules and does not mount indicators after a lookup failure", async () => {
  state.dashboard = undefined as never;
  state.pending = true;
  let host = await render(["tickets.dashboard.read"]);
  expect(host.textContent).toContain("Carregando dashboards");
  expect(host.querySelector('[role="tabpanel"]')).toBeNull();
  state.pending = false;
  state.error = true;
  host = await render(["tickets.dashboard.read"]);
  expect(host.textContent).toContain("Não foi possível carregar");
  expect(host.querySelector('[role="tabpanel"]')).toBeNull();
});
