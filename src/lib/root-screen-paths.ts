export const ROOT_SCREEN_PATHS = {
  "/admin": "/",
  "/admin/assinaturas": "/assinaturas",
  "/admin/configuracoes": "/assinaturas/configuracoes",
  "/admin/controle-tenants": "/assinaturas/controle-tenants",
  "/admin/empresas": "/cadastros/clientes",
  "/admin/produtos": "/assinaturas/produtos",
  "/admin/planos": "/assinaturas/planos",
  "/admin/financeiro": "/assinaturas/financeiro",
  "/admin/tenants": "/assinaturas/tenants",
  "/admin/suporte": "/assinaturas/suporte",
  "/admin/auditoria": "/assinaturas/auditoria",
  "/admin/logs": "/assinaturas/logs",
  "/admin/monitoramento": "/assinaturas/monitoramento",
  "/admin/licencas": "/assinaturas/licencas",
} as const;
export function rootScreenPath(path: string) {
  for (const [old, next] of Object.entries(ROOT_SCREEN_PATHS).sort(
    (a, b) => b[0].length - a[0].length,
  )) {
    if (path === old || (old !== "/admin" && path.startsWith(old + "/")))
      return next + path.slice(old.length);
  }
  return path;
}
