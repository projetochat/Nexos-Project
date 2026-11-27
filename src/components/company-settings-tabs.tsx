import { ModuleSettingsRestore } from "./module-settings-restore";
import { VariablesSettingsPage } from "@/routes/configuracoes.variaveis";
import { selectedSettingsTab, settingsTabState } from "@/lib/settings-tab-navigation";
import { settingsDestination } from "@/lib/settings-route-context";
import { Link, useRouterState } from "@tanstack/react-router";
import { SectionHeader } from "@/components/ui-kit";
import { RegistrationCasePage } from "@/routes/configuracoes.padrao-cadastros";
import { ContactFieldsSettings } from "@/routes/configuracoes.campos-contato";
import { TableDictionary } from "@/components/table-dictionary";
import { ElementDictionary } from "@/components/element-dictionary";
import { MenuConfiguration } from "@/components/app-shell";
import { useMenuLayout } from "@/hooks/use-menu-layout";
import { usePresentedSession } from "@/lib/unified-session-runtime";
import { allowedCompanySettingsTabs, type CompanySettingsTab } from "@/lib/company-settings-tabs";
export function CompanySettingsTabs({
  financial = false,
  tab,
}: {
  financial?: boolean;
  tab?: CompanySettingsTab;
}) {
  const location = useRouterState({ select: (s) => s.location });
  const active =
    (location.pathname === "/configuracoes/geral" ? selectedSettingsTab(location) : undefined) ??
    tab ??
    "padrao-cadastros";
  const user = usePresentedSession((state) => state.user);
  const menu = useMenuLayout();
  const tabs = allowedCompanySettingsTabs(user, menu.isLoading || menu.canConfigure);
  const allowed = tabs.some((item) => item.id === active);
  return (
    <div className="min-w-0 space-y-5">
      <SectionHeader title="Geral" actions={<ModuleSettingsRestore scope="general" />} />
      <nav
        role="tablist"
        aria-label="Configurações da empresa"
        className="flex min-w-0 flex-wrap gap-x-1 border-b border-border text-sm"
      >
        {tabs.map((item) => (
          <Link
            key={item.to}
            to={settingsDestination("general", item.id).to}
            search={{}}
            state={settingsTabState("/configuracoes/geral", item.id)}
            role="tab"
            aria-selected={item.id === active}
            aria-controls={`company-panel-${item.id}`}
            id={`company-tab-${item.id}`}
            aria-current={item.id === active ? "page" : undefined}
            className={`max-w-full border-b-2 px-3 py-3 transition ${item.id === active ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"}`}
          >
            {item.label}
          </Link>
        ))}
      </nav>
      <section
        role="tabpanel"
        id={`company-panel-${active}`}
        aria-labelledby={`company-tab-${active}`}
        className="min-w-0"
      >
        {active === "menu" && menu.isLoading ? (
          <p role="status">Carregando configuração de menu...</p>
        ) : !allowed ? (
          <p role="status">Seu perfil não possui acesso a estas configurações.</p>
        ) : active === "padrao-cadastros" ? (
          <RegistrationCasePage />
        ) : active === "campos-adicionais" ? (
          <ContactFieldsSettings />
        ) : active === "variables" ? (
          <VariablesSettingsPage />
        ) : active === "menu" ? (
          <MenuConfiguration inline />
        ) : active === "dicionario-tabelas" ? (
          <TableDictionary />
        ) : (
          <ElementDictionary />
        )}
      </section>
    </div>
  );
}
