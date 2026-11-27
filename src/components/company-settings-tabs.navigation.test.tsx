vi.mock("@/routes/configuracoes.variaveis", () => ({
  VariablesSettingsPage: () => <div>Variables</div>,
}));
import { cleanSettingsTabUrl, selectedSettingsTab } from "@/lib/settings-tab-navigation";
// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import {
  createRootRoute,
  createRoute,
  createRouter,
  createMemoryHistory,
  RouterProvider,
} from "@tanstack/react-router";
import { it, expect, vi } from "vitest";
vi.mock("@/lib/unified-session-runtime", () => ({
  usePresentedSession: (selector: TestSessionSelector) =>
    selector({
      user: {
        roleKey: "tenant_admin",
        permissions: [
          "settings.manage",
          "contacts.read",
          "roles.read",
          "menu.configure",
          "central.access",
          "platform.table_dictionary.read",
        ],
      },
    }),
}));
vi.mock("@/hooks/use-menu-layout", () => ({
  useMenuLayout: () => ({ canConfigure: true, isLoading: false }),
}));
vi.mock("@/routes/configuracoes.empresa", () => ({
  EmpresaSettings: () => <div>Company form</div>,
}));
vi.mock("@/components/company-financial-settings", () => ({
  FinanceiroSettings: () => <div>Financial history</div>,
}));
vi.mock("@/routes/configuracoes.padrao-cadastros", () => ({
  RegistrationCasePage: () => <div>Case form</div>,
}));
vi.mock("@/routes/configuracoes.campos-contato", () => ({
  ContactFieldsSettings: () => <div>Fields form</div>,
}));
vi.mock("@/components/table-dictionary", () => ({
  TableDictionary: () => <div>Table dictionary</div>,
}));
vi.mock("@/components/element-dictionary", () => ({
  ElementDictionary: () => <div>Dictionary</div>,
}));
vi.mock("@/components/app-shell", () => ({ MenuConfiguration: () => <div>Menu editor</div> }));
import { CompanySettingsTabs } from "./company-settings-tabs";
import { COMPANY_SETTINGS_TABS } from "@/lib/company-settings-tabs";
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
it("navigates all current company tabs with the real router and keeps the tab bar visible", async () => {
  const parent = createRootRoute();
  const children = [
    createRoute({
      getParentRoute: () => parent,
      path: "/configuracoes/geral",
      beforeLoad: ({ location }) => cleanSettingsTabUrl("general", location),
      validateSearch: (s: Record<string, unknown>) => ({ tab: s.tab }),
      component: () => <CompanySettingsTabs />,
    }),
  ];
  const router = createRouter({
    routeTree: parent.addChildren(children),
    history: createMemoryHistory({ initialEntries: ["/configuracoes/geral?tab=padrao-cadastros"] }),
  });
  await router.load();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await React.act(() => root.render(<RouterProvider router={router} />));
    expect(host.querySelector('[role="tablist"]')?.classList.contains("flex-wrap")).toBe(true);
    const contents = [
      "Menu editor",
      "Case form",
      "Fields form",
      "Variables",
      "Dictionary",
      "Table dictionary",
    ];
    for (let index = 0; index < COMPANY_SETTINGS_TABS.length; index++) {
      const tab = COMPANY_SETTINGS_TABS[index];
      const link = host.querySelector<HTMLAnchorElement>(`#company-tab-${tab.id}`)!;
      await React.act(async () => {
        link.dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 }));
        await router.load();
      });
      expect(router.state.location.pathname).toBe("/configuracoes/geral");
      expect(router.state.location.searchStr).toBe("");
      expect(selectedSettingsTab(router.state.location)).toBe(tab.id);
      expect(link.getAttribute("href")).toBe("/configuracoes/geral");
      expect(host.querySelector('[role="tabpanel"]')?.textContent).toContain(contents[index]);
      expect(host.querySelectorAll('[role="tab"]')).toHaveLength(COMPANY_SETTINGS_TABS.length);
      expect(host.querySelector('[aria-selected="true"]')?.textContent).toBe(tab.label);
    }
  } finally {
    await React.act(() => root.unmount());
    host.remove();
  }
});

vi.mock("./module-settings-restore", () => ({ ModuleSettingsRestore: () => null }));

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
