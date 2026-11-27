export const GROUPED_ROUTE_PATHS = {
  "/chat/inbox": "/chat",
  "/inbox": "/chat",
  "/historico": "/chat/historico-conversas",
  "/campanhas": "/chat/campanhas",
  "/agendamentos": "/chat/agendamentos",
  "/grupos": "/cadastros/gerenciar-grupos",
  "/etiquetas": "/cadastros/etiquetas",
  "/mensagens-rapidas": "/cadastros/mensagens-rapidas",
  "/instancias": "/cadastros/instancias",
  "/chatbot": "/cadastros/fluxo-bot",
  "/automacoes": "/cadastros/automacoes",
  "/filas": "/chat/filas",
  "/produtos": "/assinaturas/produtos",
  "/planos": "/assinaturas/planos",
  "/financeiro": "/assinaturas/financeiro",
  "/tenants": "/assinaturas/tenants",
  "/controle-tenants": "/assinaturas/tenants",
  "/auditoria": "/configuracoes/auditoria",
  "/logs": "/configuracoes/logs",
  "/monitoramento": "/configuracoes/monitoramento",
  "/licencas": "/configuracoes/licencas",
  "/suporte": "/assinaturas/suporte",
} as const;
export function groupedRoutePath(path: string): string {
  for (const [before, after] of Object.entries(GROUPED_ROUTE_PATHS).sort(
    (a, b) => b[0].length - a[0].length,
  )) {
    if (path === before || path.startsWith(before + "/")) return after + path.slice(before.length);
  }
  return path;
}
