/** Default screen order, independent of a tenant's saved/custom menu layout. */
export const DEFAULT_SIDEBAR_SCREEN_ORDER = [
  "/",
  "/chat",
  "/chat/historico-conversas",
  "/chat/campanhas",
  "/chat/agendamentos",
  "/cadastros/contatos",
  "/cadastros/gerenciar-grupos",
  "/cadastros/departamentos",
  "/cadastros/etiquetas",
  "/cadastros/mensagens-rapidas",
  "/cadastros/fluxo-bot",
  "/cadastros/atendentes",
  "/cadastros/perfis-acesso",
  "/cadastros/instancias",
  "/cadastros/agente-ia",
  "/cadastros/clientes",
  "/chamados",
  "/chamados/clientes",
  "/chamados/agente-ia",
  "/assinaturas/clientes",
  "/cadastros/assinaturas-produtos",
  "/assinaturas/planos",
  "/assinaturas",
  "/assinaturas/financeiro",
  "/assinaturas/tenants",
  "/telemetria",
  "/telemetria/clientes",
  "/telemetria/veiculos",
  "/configuracoes/eventos-telemetria",
  "/configuracoes/integracoes-telemetria",
  "/telemetria/relatorios",
  "/configuracoes",
] as const;
const permissionScreens: ReadonlyArray<readonly [string, string]> = [
  ["contacts.", "/cadastros/contatos"],
  ["departments.", "/cadastros/departamentos"],
  ["users.", "/cadastros/atendentes"],
  ["roles.", "/cadastros/perfis-acesso"],
  ["conversations.", "/chat"],
  ["messages.", "/chat"],
  ["leads.", "/chat"],
  ["groups.", "/cadastros/gerenciar-grupos"],
  ["history.", "/chat/historico-conversas"],
  ["campaigns.", "/chat/campanhas"],
  ["schedules.", "/chat/agendamentos"],
  ["chat.tags.", "/cadastros/etiquetas"],
  ["chat.quick_replies.", "/cadastros/mensagens-rapidas"],
  ["bot_flows.", "/cadastros/fluxo-bot"],
  ["connections.", "/cadastros/instancias"],
  ["ai_agents.", "/cadastros/agente-ia"],
  ["tickets.", "/chamados"],
  ["subscriptions.products.", "/cadastros/assinaturas-produtos"],
  ["subscriptions.plans.", "/assinaturas/planos"],
  ["subscriptions.contracts.", "/assinaturas"],
  ["subscriptions.finance.", "/assinaturas/financeiro"],
  ["subscriptions.tenants.", "/assinaturas/tenants"],
  ["telemetry.", "/telemetria"],
];
export function defaultSidebarPermissionOrder(group: { items: ReadonlyArray<{ id: string }> }) {
  const id = group.items[0]?.id ?? "";
  if (id.startsWith("kanban.")) return 1.5;
  if (id.startsWith("dashboard.") || id.includes(".dashboard.")) return -1;
  if (
    id === "settings.manage" ||
    id === "menu.configure" ||
    (id.endsWith(".configure") &&
      ["chat.configure", "tickets.configure", "telemetry.settings.configure"].includes(id))
  )
    return DEFAULT_SIDEBAR_SCREEN_ORDER.length;
  const path = permissionScreens.find(([prefix]) => id.startsWith(prefix))?.[1];
  const rank = DEFAULT_SIDEBAR_SCREEN_ORDER.findIndex((item) => item === path);
  return rank < 0 ? DEFAULT_SIDEBAR_SCREEN_ORDER.length - 0.5 : rank;
}
