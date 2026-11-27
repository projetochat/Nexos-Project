import { LEGACY_SETTINGS_CONTEXTS, settingsDestination } from "./settings-route-context";
const CONTEXT_ALIASES: Record<string, string> = {
  "/cadastros/perfis": "/cadastros/perfis-acesso",
  "/cadastros/grupos-whatsapp": "/cadastros/gerenciar-grupos",
  "/configuracoes/dicionario-tabelas": "/configuracoes/empresas-dicionario-tabelas",
  "/assinaturas/produtos": "/cadastros/assinaturas-produtos",
  "/configuracoes/empresa": "/configuracoes/empresas",
  "/configuracoes/financeiro": "/configuracoes/empresas-financeiro",
  "/cadastros/empresa": "/configuracoes/empresas",
  "/cadastros/padrao-cadastros": "/configuracoes/empresas-padrao-cadastros",
  "/cadastros/campos-adicionais": "/configuracoes/empresas-campos-adicionais",
  "/configuracoes/campos-contato": "/configuracoes/empresas-campos-adicionais",
  "/assinaturas/licencas": "/configuracoes/licencas",
  "/assinaturas/monitoramento": "/configuracoes/monitoramento",
  "/assinaturas/logs": "/configuracoes/logs",
  "/assinaturas/auditoria": "/configuracoes/auditoria",
  "/telemetria/integracoes": "/configuracoes/integracoes-telemetria",
  "/telemetria/eventos": "/configuracoes/eventos-telemetria",
  "/chat/instancias": "/cadastros/instancias",
  "/chat/etiquetas": "/cadastros/etiquetas",
  "/chat/mensagens-rapidas": "/cadastros/mensagens-rapidas",
  "/chat/grupos": "/cadastros/gerenciar-grupos",
  "/chat/fluxo-bot": "/cadastros/fluxo-bot",
  "/chat/automacoes": "/cadastros/automacoes",
  "/configuracoes/padrao-cadastros": "/configuracoes/empresas-padrao-cadastros",
  "/configuracoes/campos-adicionais": "/configuracoes/empresas-campos-adicionais",
  "/configuracoes/permissoes": "/configuracoes/empresas",
  "/configuracoes/empresas-permissoes": "/configuracoes/empresas",
  "/configuracoes/dicionario-elementos": "/configuracoes/empresas-dicionario-elementos",
};
export const OPERATIONAL_CONTEXT_PATHS = {
  products: "/cadastros/assinaturas-produtos",
  plans: "/cadastros/assinaturas-planos",
  contracts: "/cadastros/assinaturas-contratos",
  invoices: "/cadastros/assinaturas-faturas",
} as const;
export const PLATFORM_CONTEXT_PATHS = {
  plataforma: "/configuracoes/plataforma",
  licencas: "/configuracoes/licencas",
  monitoramento: "/configuracoes/monitoramento",
  log: "/configuracoes/logs",
  auditoria: "/configuracoes/auditoria",
} as const;
/** Only selectors of a whole screen are consumed. Filters and record IDs are retained. */
export function screenContextTarget(to: string, search: Record<string, unknown> = {}) {
  let path = CONTEXT_ALIASES[to] ?? to;
  const next = { ...search };
  let used: string | undefined;
  if (to === "/cadastros/empresa" && next.tab === "plataforma") {
    path = PLATFORM_CONTEXT_PATHS.plataforma;
    used = "tab";
  } else if (to === "/cadastros/empresa" && next.tab === "elementos") {
    path = "/configuracoes/empresas-dicionario-elementos";
    used = "tab";
  } else if (
    to === "/assinaturas/configuracoes" &&
    typeof next.tab === "string" &&
    Object.hasOwn(PLATFORM_CONTEXT_PATHS, next.tab)
  ) {
    path = PLATFORM_CONTEXT_PATHS[next.tab as keyof typeof PLATFORM_CONTEXT_PATHS];
    used = "tab";
  } else if (
    to === "/cadastros/assinaturas" &&
    typeof next.tab === "string" &&
    Object.hasOwn(OPERATIONAL_CONTEXT_PATHS, next.tab)
  ) {
    path = OPERATIONAL_CONTEXT_PATHS[next.tab as keyof typeof OPERATIONAL_CONTEXT_PATHS];
    used = "tab";
  } else if (
    to === "/configuracoes/controle-numeracao" &&
    (next.module === "CHAT" || next.module === "TICKET")
  ) {
    path =
      next.module === "CHAT"
        ? "/configuracoes/controle-numeracao-chat"
        : "/configuracoes/controle-numeracao-chamados";
    used = "module";
  }
  if (used) delete next[used];
  const section = LEGACY_SETTINGS_CONTEXTS[path];
  if (section) {
    const canonical = settingsDestination(section.section, section.tab);
    return { to: canonical.to, search: { ...next, ...canonical.search } };
  }
  return { to: path, search: next };
}
