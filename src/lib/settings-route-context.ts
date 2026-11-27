/** One stable pathname per settings section. Tab state is explicit and survives reload. */
export const SETTINGS_SECTIONS = {
  general: {
    path: "/configuracoes/geral",
    tabs: {
      "padrao-cadastros": "Padrão de Cadastros",
      "campos-adicionais": "Campos Adicionais",
      menu: "Configuração de Menu",
      variables: "Variáveis",
      "dicionario-elementos": "Dicionário de Elementos",
      "dicionario-tabelas": "Dicionário de Tabelas",
    },
  },
  chat: {
    path: "/configuracoes/chat",
    tabs: {
      "chat-parameters": "Parâmetros Gerais",
      waiting: "Clientes em Espera",
      "chat-filters": "Apresentação do Chat",
      "chat-numbering": "Numeração do Chat",
      channels: "Integrações do Chat",
      notifications: "Notificações",
    },
  },
  tickets: {
    path: "/configuracoes/chamados",
    tabs: { "ticket-numbering": "Numeração de Chamados" },
  },
  telemetry: {
    path: "/configuracoes/telemetria",
    tabs: { "telemetry-events": "Eventos", "telemetry-integrations": "Integrações" },
  },
  subscriptions: {
    path: "/configuracoes/assinaturas",
    tabs: {
      platform: "Configuração da Plataforma",
      licencas: "Licenças",
      monitoramento: "Monitoramento",
      log: "Log",
      auditoria: "Auditoria",
    },
  },
} as const;
export type SettingsSection = keyof typeof SETTINGS_SECTIONS;
export const LEGACY_SETTINGS_CONTEXTS: Record<string, { section: SettingsSection; tab: string }> = {
  "/configuracoes/empresas-dicionario-elementos": {
    section: "general",
    tab: "dicionario-elementos",
  },
  "/configuracoes/empresas-dicionario-tabelas": { section: "general", tab: "dicionario-tabelas" },
  "/configuracoes/empresas-padrao-cadastros": { section: "general", tab: "padrao-cadastros" },
  "/configuracoes/empresas-campos-adicionais": { section: "general", tab: "campos-adicionais" },
  "/configuracoes/empresas-menu": { section: "general", tab: "menu" },
  "/configuracoes/filtros-chat": { section: "chat", tab: "chat-filters" },
  "/configuracoes/chat-impressao": { section: "chat", tab: "chat-parameters" },
  "/configuracoes/chat-parametros": { section: "chat", tab: "chat-parameters" },
  "/configuracoes/controle-numeracao-chat": { section: "chat", tab: "chat-numbering" },
  "/configuracoes/integracoes": { section: "chat", tab: "channels" },
  "/configuracoes/variaveis": { section: "general", tab: "variables" },
  "/configuracoes/controle-numeracao-chamados": { section: "tickets", tab: "ticket-numbering" },
  "/configuracoes/eventos-telemetria": { section: "telemetry", tab: "telemetry-events" },
  "/configuracoes/integracoes-telemetria": { section: "telemetry", tab: "telemetry-integrations" },
  "/configuracoes/plataforma": { section: "subscriptions", tab: "platform" },
  "/configuracoes/licencas": { section: "subscriptions", tab: "licencas" },
  "/configuracoes/monitoramento": { section: "subscriptions", tab: "monitoramento" },
  "/configuracoes/logs": { section: "subscriptions", tab: "log" },
  "/configuracoes/auditoria": { section: "subscriptions", tab: "auditoria" },
};
export function settingsDestination(section: SettingsSection, tab: string) {
  return {
    to: SETTINGS_SECTIONS[section].path,
    search: { tab: section === "chat" && tab === "queues" ? "chat-filters" : tab },
  };
}
export function settingsTabLabel(path: string, tab: unknown) {
  const section = Object.values(SETTINGS_SECTIONS).find((s) => s.path === path);
  const defaults: Record<string, string> = {
    "/configuracoes/geral": "padrao-cadastros",
    "/configuracoes/chat": "chat-parameters",
    "/configuracoes/chamados": "ticket-numbering",
    "/configuracoes/telemetria": "telemetry-events",
    "/configuracoes/assinaturas": "platform",
  };
  const active = typeof tab === "string" ? tab : defaults[path];
  return section ? (section.tabs as Record<string, string>)[active] : undefined;
}
