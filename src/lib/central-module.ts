const CONFIGURATION_CENTRAL_SOURCES: Record<string, string> = {
  "/configuracoes/plataforma": "/assinaturas/configuracoes",
  "/configuracoes/licencas": "/assinaturas/licencas",
  "/configuracoes/monitoramento": "/assinaturas/monitoramento",
  "/configuracoes/logs": "/assinaturas/logs",
  "/configuracoes/auditoria": "/assinaturas/auditoria",
};
import { groupedRoutePath } from "./grouped-route-paths";
import { rootScreenPath } from "./root-screen-paths";
/** These grants come only from the server's Root/profile validation. */
export const CENTRAL_ACCESS = "central.access";
export const CENTRAL_MODULE_ROUTES = [
  { to: "/", label: "Dashboard", permission: "platform.dashboard.read" },
  { to: "/assinaturas/produtos", label: "Produtos", permission: "platform.plans.read" },
  { to: "/assinaturas/planos", label: "Planos", permission: "platform.plans.read" },
  { to: "/assinaturas", label: "Assinaturas", permission: "platform.subscriptions.read" },
  { to: "/assinaturas/financeiro", label: "Financeiro", permission: "platform.subscriptions.read" },
  { to: "/assinaturas/tenants", label: "Tenant", permission: "platform.tenants.read" },

  {
    to: "/assinaturas/configuracoes",
    label: "Configurações",
    permission: "platform.settings.read",
  },
  { to: "/assinaturas/auditoria", label: "Auditoria", permission: "platform.audit.read" },
  { to: "/assinaturas/logs", label: "Logs", permission: "platform.audit.read" },
  {
    to: "/assinaturas/monitoramento",
    label: "Monitoramento",
    permission: "platform.system.health.read",
  },
  { to: "/assinaturas/licencas", label: "Licenças", permission: "platform.plans.read" },
  { to: "/assinaturas/suporte", label: "Suporte", permission: "platform.tenants.read" },
] as const;
export function hasCentralAccess(permissions?: readonly string[], roleKey?: string) {
  return roleKey !== "customer_portal" && permissions?.includes(CENTRAL_ACCESS) === true;
}
export function isCentralRoute(path: string) {
  path = CONFIGURATION_CENTRAL_SOURCES[path] ?? groupedRoutePath(path);
  if (path === "/dashboard-admin") return true;
  if (path === "/admin" || path.startsWith("/admin/")) return true;
  // / and /assinaturas are shared tenant routes, authorized by their chosen surface.
  return (
    path !== "/" &&
    path !== "/assinaturas" &&
    CENTRAL_MODULE_ROUTES.some(
      (item) =>
        item.to !== "/" &&
        item.to !== "/assinaturas" &&
        (path === item.to || path.startsWith(item.to + "/")),
    )
  );
}
export function canAccessCentralRoute(
  path: string,
  permissions?: readonly string[],
  roleKey?: string,
) {
  if (
    CONFIGURATION_CENTRAL_SOURCES[path] ||
    Object.values(CONFIGURATION_CENTRAL_SOURCES).includes(path)
  )
    return (
      hasCentralAccess(permissions, roleKey) &&
      permissions?.includes("platform.settings.update") === true
    );
  path =
    CONFIGURATION_CENTRAL_SOURCES[path] ??
    (path === "/dashboard-admin" ? "/" : groupedRoutePath(rootScreenPath(path)));
  if (path === "/cadastros/assinaturas-produtos") path = "/assinaturas/produtos";
  if (!hasCentralAccess(permissions, roleKey)) return false;
  if (Object.values(CONFIGURATION_CENTRAL_SOURCES).includes(path))
    return permissions?.includes("platform.settings.update") === true;
  const route = CENTRAL_MODULE_ROUTES.filter((item) =>
    item.to === "/" ? path === item.to : path === item.to || path.startsWith(item.to + "/"),
  ).sort((a, b) => b.to.length - a.to.length)[0];
  if (path === "/assinaturas/financeiro" && permissions?.includes("platform.finance.read"))
    return true;
  return Boolean(route && permissions?.includes(route.permission));
}
export function centralHome(permissions?: readonly string[]) {
  return (
    CENTRAL_MODULE_ROUTES.slice(1).find((item) => canAccessCentralRoute(item.to, permissions))
      ?.to ?? "/"
  );
}
