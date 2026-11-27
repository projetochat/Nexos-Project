import { canAccessCentralRoute } from "./central-module";
/** Same order as the visible dashboard tabs. */
export const DASHBOARD_TAB_ORDER = [
  "admin",
  "chat",
  "tickets",
  "telemetry",
  "subscriptions",
] as const;
export type DashboardTab = (typeof DASHBOARD_TAB_ORDER)[number];
export function dashboardAccess(
  user: { roleKey?: string; permissions?: readonly string[] } | null | undefined,
  modules: Partial<Record<"chat" | "tickets" | "telemetry" | "subscriptions", boolean>>,
) {
  const internal = Boolean(user) && user?.roleKey !== "customer_portal";
  const permissions = user?.permissions ?? [];
  return {
    admin: internal && canAccessCentralRoute("/admin", permissions, user?.roleKey),
    chat: internal && modules.chat === true && permissions.includes("dashboard.read"),
    tickets: internal && modules.tickets === true && permissions.includes("tickets.dashboard.read"),
    telemetry:
      internal && modules.telemetry === true && permissions.includes("telemetry.dashboard.read"),
    subscriptions:
      internal &&
      modules.subscriptions === true &&
      permissions.includes("subscriptions.dashboard.read"),
  };
}
export function firstAllowedDashboard(access: Record<DashboardTab, boolean>): DashboardTab | null {
  return DASHBOARD_TAB_ORDER.find((tab) => access[tab]) ?? null;
}
