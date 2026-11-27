export const settingsTabs = [
  { value: "plataforma", label: "Configuração da Plataforma" },
  { value: "licencas", label: "Licenças" },
  { value: "monitoramento", label: "Monitoramento" },
  { value: "log", label: "Log" },
  { value: "auditoria", label: "Auditoria" },
] as const;

export type SettingsTab = (typeof settingsTabs)[number]["value"];

export function normalizeTab(value: unknown): SettingsTab {
  return settingsTabs.some((tab) => tab.value === value) ? (value as SettingsTab) : "plataforma";
}
