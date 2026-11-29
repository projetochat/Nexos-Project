// @vitest-environment jsdom
import * as React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({
  pending: true,
  error: false,
  features: undefined as Record<string, boolean> | undefined,
  navigate: vi.fn(),
  pathname: "/inbox/synthetic-conversation",
  user: {
    id: "synthetic-user",
    role: "admin",
    roleKey: "tenant_admin",
    keepSidebarCollapsed: false,
    permissions: ["conversations.read", "dashboard.read"],
  },
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    to,
    activeOptions,
    search,
    state,
    ...props
  }: import("react").ComponentProps<"a"> & {
    to: string;
    activeOptions?: unknown;
    search?: unknown;
    state?: unknown;
  }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
  useNavigate: () => state.navigate,
  useRouterState: ({ select }: { select: (value: unknown) => unknown }) =>
    select({ location: { pathname: state.pathname }, isLoading: false, isTransitioning: false }),
}));
vi.mock("@/lib/session", async () => ({
  ...(await vi.importActual<typeof import("@/lib/session")>("@/lib/session")),
  useSession: (selector: (value: unknown) => unknown) =>
    selector({ user: state.user, hydrated: true, loginPath: "/login" }),
}));
vi.mock("@/hooks/use-tenant-entitlements", async () => ({
  ...(await vi.importActual<typeof import("@/hooks/use-tenant-entitlements")>(
    "@/hooks/use-tenant-entitlements",
  )),
  useTenantEntitlements: () => ({
    data: state.features ? { features: state.features } : undefined,
    isPending: state.pending,
    isError: state.error,
  }),
}));
vi.mock("@/lib/realtime/hooks", () => ({ useInstanceAccessUpdates: () => {} }));
vi.mock("./tenant-onboarding-boundary", () => ({
  TenantOnboardingBoundary: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("@/lib/trixus-api", async () => ({
  ...(await vi.importActual<typeof import("@/lib/trixus-api")>("@/lib/trixus-api")),
  notificationApi: { list: vi.fn(async () => ({ items: [], unread: 0 })) },
  conversationApi: { get: vi.fn(async () => ({ id: "synthetic-conversation" })) },
}));
vi.mock("./theme-context", () => ({ useTheme: () => ({ theme: "light", setTheme: vi.fn() }) }));
import { AppShellFull } from "./app-shell";
let root: Root;
let host: HTMLDivElement;
let queryClient: QueryClient;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  state.pending = true;
  state.pathname = "/inbox/synthetic-conversation";
  state.user.keepSidebarCollapsed = false;
  state.error = false;
  state.features = undefined;
  state.navigate.mockReset();
  state.user.permissions = ["conversations.read", "dashboard.read"];
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("Network blocked in isolated Chat shell test");
    }),
  );
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await React.act(async () => root.unmount());
  queryClient.clear();
  host.remove();
  expect(fetch).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});
async function render() {
  await React.act(async () =>
    root.render(
      <QueryClientProvider client={queryClient}>
        <AppShellFull>
          <div>Protected Chat content</div>
        </AppShellFull>
      </QueryClientProvider>,
    ),
  );
}
it("does not mount Chat or navigate before entitlements resolve", async () => {
  await render();
  expect(host.textContent).not.toContain("Protected Chat content");
  expect(state.navigate).not.toHaveBeenCalled();
});
it.each(["/cadastros/agentes-ia", "/cadastros/agente-ia", "/agente-ia"])(
  "preserves %s while module permissions load after refresh",
  async (pathname) => {
    state.pathname = pathname;
    state.user.permissions.push("ai_agents.read");
    await render();
    expect(state.navigate).not.toHaveBeenCalled();
    expect(host.textContent).not.toContain("Protected Chat content");
    state.pending = false;
    state.features = { chat: true, tickets: false };
    await render();
    expect(state.navigate).not.toHaveBeenCalled();
    expect(host.textContent).toContain("Protected Chat content");
  },
);
it("redirects a disabled Chat route to the permitted shared dashboard", async () => {
  state.pending = false;
  state.features = { chat: false, campaigns: false, tickets: true };
  state.user.permissions.push("tickets.dashboard.read");
  await render();
  expect(host.textContent).not.toContain("Protected Chat content");
  expect(state.navigate).toHaveBeenCalledWith({ to: "/" });
});
it("does not fail open after an entitlement error even if stale features enabled Chat", async () => {
  state.pending = false;
  state.error = true;
  state.features = { chat: true, campaigns: true, tickets: true };
  await render();
  expect(host.textContent).not.toContain("Protected Chat content");
  expect(state.navigate).toHaveBeenCalledWith({ to: "/perfil" });
});

it("uses the safe profile destination when no permitted module dashboard remains", async () => {
  state.pending = false;
  state.features = { chat: false, campaigns: false, tickets: true };
  await render();
  expect(host.textContent).not.toContain("Protected Chat content");
  expect(state.navigate).toHaveBeenCalledWith({ to: "/perfil" });
});

it("previews a collapsed sidebar only for the mouse without changing the preference", async () => {
  state.pending = false;
  state.features = { chat: true };
  state.user.keepSidebarCollapsed = true;
  await render();
  const sidebar = host.querySelector("aside[data-sidebar-preference-collapsed]")!;
  expect(sidebar).not.toBeNull();
  const point = (type: string, pointerType: string) => {
    const event = new MouseEvent(type, { bubbles: true });
    Object.defineProperty(event, "pointerType", { value: pointerType });
    sidebar.dispatchEvent(event);
  };
  const fixedLinks = () => [...sidebar.querySelectorAll<HTMLElement>("[data-sidebar-fixed-icon]")];
  const before = fixedLinks().map((link) => link.className);
  expect(before.length).toBeGreaterThan(0);
  expect(
    before.every((classes) => classes.includes("h-9 w-full justify-start gap-3 pl-2.5 pr-2")),
  ).toBe(true);
  const groupSlots = () => [...sidebar.querySelectorAll("nav p")];
  expect(groupSlots().every((slot) => slot.className.includes("h-4 pl-2 leading-4"))).toBe(true);
  await React.act(async () => point("pointerover", "touch"));
  expect(sidebar.hasAttribute("data-sidebar-preview")).toBe(false);
  await React.act(async () => point("pointerover", "mouse"));
  expect(sidebar.getAttribute("data-sidebar-preview")).toBe("true");
  expect(fixedLinks().map((link) => link.className)).toEqual(before);
  expect(groupSlots().every((slot) => slot.className.includes("h-4 pl-2 leading-4"))).toBe(true);
  await React.act(async () => point("pointerout", "mouse"));
  expect(sidebar.hasAttribute("data-sidebar-preview")).toBe(false);
  expect(state.user.keepSidebarCollapsed).toBe(true);
  expect(fixedLinks().map((link) => link.className)).toEqual(before);
});

it.each([
  "/configuracoes/geral",
  "/configuracoes/chat",
  "/configuracoes/chamados",
  "/configuracoes/telemetria",
  "/configuracoes/assinaturas",
])("waits for entitlements on direct settings reload: %s", async (path) => {
  state.pathname = path;
  state.user.permissions = [
    "settings.manage",
    "chat.configure",
    "tickets.configure",
    "telemetry.settings.configure",
  ];
  await render();
  expect(state.navigate).not.toHaveBeenCalled();
  expect(host.textContent).not.toContain("Protected Chat content");
});

it("omits the client name from the user menu while preserving account details", async () => {
  state.pathname = "/inbox/synthetic-conversation";
  state.pending = false;
  state.features = { chat: true };
  Object.assign(state.user, {
    nome: "Usuário sintético",
    email: "usuario@example.test",
    empresaNome: "Cliente que não deve aparecer",
    lastAccessAt: "2026-11-24T12:00:00Z",
  });
  await render();
  const trigger = host.querySelector<HTMLButtonElement>("[data-profile-menu-trigger]")!;
  await React.act(async () => trigger.click());
  expect(host.textContent).toContain("Usuário sintético");
  expect(host.textContent).toContain("usuario@example.test");
  expect(host.textContent).toContain("Último login:");
  expect(host.textContent).not.toContain("Cliente que não deve aparecer");
});

it("treats the Kanban route as a screen rather than a conversation identifier", async () => {
  state.pathname = "/chat/kanban";
  state.pending = false;
  state.error = false;
  state.features = { chat: true };
  state.user.permissions = ["conversations.read", "kanban.access"];
  const { conversationApi } = await import("@/lib/trixus-api");
  vi.mocked(conversationApi.get).mockClear();
  await render();
  expect(conversationApi.get).not.toHaveBeenCalled();
  expect(host.textContent).not.toContain("Conversa indisponível");
  expect(host.textContent).toContain("Kanban");
});
