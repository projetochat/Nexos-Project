// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { it, expect, vi, afterEach } from "vitest";
const state = vi.hoisted(() => ({
  user: { roleKey: "tenant_admin", permissions: ["settings.manage"] } as {
    roleKey?: string;
    permissions: string[];
  },
  search: { tab: "elementos" } as { tab?: string },
}));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute:
    () =>
    <T,>(options: T) => ({ ...options, useSearch: () => state.search, useNavigate: () => vi.fn() }),
}));
vi.mock("@/lib/unified-session-runtime", () => ({
  usePresentedSession: (selector: TestSessionSelector) => selector({ user: state.user }),
}));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: import("react").PropsWithChildren) => <div>{children}</div>,
  PageContainer: ({ children }: import("react").PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("@/components/settings-hub", () => ({
  SettingsBackLink: () => <div>Todas as configurações</div>,
}));
vi.mock("./configuracoes.empresa", () => ({
  EmpresaSettings: () => <div>REAL_COMPANY_SETTINGS</div>,
}));
vi.mock("./admin.configuracoes", () => ({
  PlatformSettingsContent: () => <div>REAL_PLATFORM_SETTINGS</div>,
}));
vi.mock("@/components/element-dictionary", () => ({
  ElementDictionary: () => <div>MOCK_DICTIONARY</div>,
}));
import { CompanySettingsPage, Route } from "./cadastros_.empresa";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: ReturnType<typeof createRoot> | undefined;
afterEach(() => {
  if (root) React.act(() => root!.unmount());
  document.body.innerHTML = "";
});
async function render(roleKey: string, permissions: string[], tab = "elementos") {
  state.user = { roleKey, permissions };
  state.search = { tab };
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await React.act(() => root!.render(<CompanySettingsPage />));
}
it("renders dictionary only in the registered root context with settings permission", async () => {
  await render("tenant_admin", ["settings.manage", "central.access"]);
  expect(document.body.textContent).toContain("MOCK_DICTIONARY");
  expect(document.body.textContent).not.toContain("REAL_COMPANY_SETTINGS");
  expect(document.body.textContent).not.toContain("REAL_PLATFORM_SETTINGS");
});
it("denies dictionary without settings.manage and denies portal even with grant", async () => {
  await render("customer_portal", ["settings.manage"]);
  expect(document.body.textContent).not.toContain("MOCK_DICTIONARY");
  expect(document.body.textContent).toContain("não possui acesso");
});
it("does not grant dictionary access to platform-only profiles", async () => {
  await render("tenant_admin", ["central.access", "platform.settings.read"]);
  expect(document.body.textContent).not.toContain("MOCK_DICTIONARY");
  expect(
    [...document.querySelectorAll("[role=tab]")].some(
      (x) => x.textContent === "Dicionário de Elementos",
    ),
  ).toBe(false);
});
it("keeps existing company tab behavior", async () => {
  await render("tenant_admin", ["settings.manage"], "");
  expect(document.body.textContent).toContain("REAL_COMPANY_SETTINGS");
  expect(document.body.textContent).not.toContain("MOCK_DICTIONARY");
});

it("hides the tab and denies direct query access in an ordinary tenant with settings permission", async () => {
  await render("tenant_admin", ["settings.manage"], "elementos");
  expect(document.body.textContent).not.toContain("MOCK_DICTIONARY");
  expect(document.querySelector('[id="company-tab-elementos"]')).toBeNull();
  expect(document.body.textContent).toContain("não possui acesso");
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
