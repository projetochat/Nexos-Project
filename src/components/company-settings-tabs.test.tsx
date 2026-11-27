vi.mock("@/routes/configuracoes.variaveis", () => ({
  VariablesSettingsPage: () => <div>Variables</div>,
}));
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { it, expect, vi } from "vitest";
vi.mock("@tanstack/react-router", () => ({
  useRouterState: (o: {
    select: (state: { location: { pathname: string; search: Record<string, unknown> } }) => unknown;
  }) => o.select({ location: { pathname: "/configuracoes/geral", search: {} } }),
  Link: ({ to, children, ...props }: import("react").ComponentProps<"a"> & { to: string }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("@/routes/configuracoes.empresa", () => ({
  EmpresaSettings: () => <div>Company form</div>,
}));
vi.mock("@/components/company-financial-settings", () => ({
  FinanceiroSettings: () => <div>Financial history</div>,
}));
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
vi.mock("@/hooks/use-menu-layout", () => ({ useMenuLayout: () => ({ canConfigure: true }) }));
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
it("opens registration settings with no duplicate Company or Financial tabs", () => {
  const html = renderToStaticMarkup(<CompanySettingsTabs />);
  expect(html).toContain("Case form");
  expect(html).not.toContain("Company form");
  expect(html).not.toContain("Financial history");
  expect(html).not.toContain('href="/configuracoes/empresas-financeiro"');
  expect(html).not.toContain('href="/configuracoes/empresas"');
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
