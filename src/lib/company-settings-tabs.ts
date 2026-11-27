import { hasCentralAccess } from "./central-module";
export const COMPANY_SETTINGS_TABS = [
  { id: "menu", label: "Configuração de Menu", to: "/configuracoes/empresas-menu" },
  {
    id: "padrao-cadastros",
    label: "Padrão de Cadastros",
    to: "/configuracoes/empresas-padrao-cadastros",
  },
  {
    id: "campos-adicionais",
    label: "Campos Adicionais",
    to: "/configuracoes/empresas-campos-adicionais",
  },
  { id: "variables", label: "Variáveis", to: "/configuracoes/variaveis" },
  {
    id: "dicionario-elementos",
    label: "Dicionário de Elementos",
    to: "/configuracoes/empresas-dicionario-elementos",
  },
  {
    id: "dicionario-tabelas",
    label: "Dicionário de Tabelas",
    to: "/configuracoes/empresas-dicionario-tabelas",
  },
] as const;
export type CompanySettingsTab = (typeof COMPANY_SETTINGS_TABS)[number]["id"];
export function allowedCompanySettingsTabs(
  user: { roleKey?: string; permissions?: readonly string[] } | null | undefined,
  canConfigureMenu: boolean,
) {
  if (!user || user.roleKey === "customer_portal") return [];
  const permissions = user.permissions ?? [];
  return COMPANY_SETTINGS_TABS.filter((tab) =>
    tab.id === "menu"
      ? permissions.includes("settings.manage") && canConfigureMenu
      : permissions.includes("settings.manage") &&
        (tab.id !== "dicionario-elementos" || hasCentralAccess(permissions, user.roleKey)) &&
        (tab.id !== "dicionario-tabelas" || hasCentralAccess(permissions, user.roleKey)),
  );
}
