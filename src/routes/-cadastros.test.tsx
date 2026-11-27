// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({
  userId: "fixture-user",
  tenantId: "fixture-tenant",
  permissions: [
    "contacts.read",
    "roles.read",
    "settings.manage",
    "chat.tags.read",
    "subscriptions.products.read",
    "subscriptions.plans.read",
  ],
  features: { chat: true, campaigns: true, tickets: true, subscriptions: true },
  error: false,
}));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (config: unknown) => config,
  Link: ({
    to,
    search,
    children,
    ...props
  }: React.PropsWithChildren<{ to: string; search?: Record<string, string> }>) => (
    <a href={to + (search ? `?${new URLSearchParams(search)}` : "")} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("@/components/app-shell", async () => {
  const { registrationGroups } = await import("@/lib/registration-catalog");
  return {
    AppShell: ({ children }: React.PropsWithChildren) => <div data-shell>{children}</div>,
    PageContainer: ({ children }: React.PropsWithChildren) => <main>{children}</main>,
    MenuConfiguration: () => <button>Config. Menu</button>,
    useRegistrationGroupsWithMenuFallback: (query: string) =>
      registrationGroups(
        state.permissions,
        state.error ? { chat: false, tickets: false, subscriptions: false } : state.features,
        query,
      ),
  };
});

vi.mock("@/hooks/use-app-shell-navigation", async () => {
  const { registrationGroups } = await import("@/lib/registration-catalog");
  return {
    useRegistrationGroupsWithMenuFallback: (query: string) =>
      registrationGroups(
        state.permissions,
        state.error ? { chat: false, tickets: false, subscriptions: false } : state.features,
        query,
      ),
  };
});

vi.mock("@/lib/unified-session-runtime", () => ({
  usePresentedSession: (select: (x: unknown) => unknown) =>
    select({
      user: { id: state.userId, empresaId: state.tenantId, permissions: state.permissions },
    }),
}));
vi.mock("@/hooks/use-tenant-entitlements", () => ({
  tenantModules: (features: unknown) => features ?? {},
  useTenantEntitlements: () => ({
    data: state.error ? undefined : { features: state.features },
    isSuccess: !state.error,
    isError: state.error,
    refetch: vi.fn(),
  }),
}));
import { RegistrationsPage } from "@/components/registrations-page";
let cleanup = async () => {};
afterEach(async () => {
  await cleanup();
  localStorage.clear();
  state.userId = "fixture-user";
  state.tenantId = "fixture-tenant";
  state.error = false;
  state.features = { chat: true, campaigns: true, tickets: true, subscriptions: true };
  vi.unstubAllGlobals();
});
async function view() {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("Network disabled in registration UI proof");
    }),
  );
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await React.act(() => root.render(<RegistrationsPage />));
  cleanup = async () => {
    await React.act(() => root.unmount());
    host.remove();
  };
  return host;
}
it("renders permitted registration groups with canonical links, excluding migrated settings", async () => {
  const host = await view();
  expect(host.querySelectorAll("[data-shell]")).toHaveLength(1);
  expect([...host.querySelectorAll("h2")].map((e) => e.textContent)).toEqual([
    "Geral",
    "Chat",
    "Assinaturas",
  ]);
  expect(host.querySelector('a[href="/cadastros/clientes"]')).not.toBeNull();
  expect(host.querySelector('a[href="/cadastros/assinaturas-planos"]')).not.toBeNull();
  expect(
    host.querySelector('a[href="/configuracoes/controle-numeracao?module=TICKET"]'),
  ).toBeNull();
  expect(host.querySelector('a[href="/admin/empresas"]')).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
});
it("retains general customers when all modules are disabled or their lookup fails", async () => {
  state.features = { chat: false, campaigns: false, tickets: false, subscriptions: false };
  state.error = true;
  const host = await view();
  expect([...host.querySelectorAll("h2")].map((e) => e.textContent)).toEqual(["Geral"]);
  expect(host.querySelector('a[href="/cadastros/clientes"]')).not.toBeNull();
  expect(host.textContent).toContain("Tentar novamente");
  expect(fetch).not.toHaveBeenCalled();
});

it("mantém os cartões como atalhos sem alfinetes", async () => {
  const host = await view();
  expect(host.querySelector('[aria-label^="Fixar no menu"]')).toBeNull();
  expect(host.querySelector('a[href="/cadastros/contatos"]')).not.toBeNull();
});

it("mantém Configuração de Menu somente em Configurações", async () => {
  const host = await view();
  expect(host.querySelector('[aria-label="Buscar cadastro"]')).not.toBeNull();
  expect(host.textContent).not.toContain("Config. Menu");
  expect(host.querySelector('a[href="/configuracoes/empresas-menu"]')).toBeNull();
});
