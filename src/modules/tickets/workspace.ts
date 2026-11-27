import type { PilotManifest, SharedPilotRuntime } from "@/lib/architecture-pilots/module-host";
export const ticketsManifest: PilotManifest = {
  schemaVersion: 1,
  id: "tickets",
  version: "1.0.0",
  hostAbi: 1,
  routes: ["/chamados", "/portal-cliente/chamados", "/portal-cliente/dashboard"],
};
export async function loadTicketsWorkspace(
  runtime: SharedPilotRuntime,
  signal: AbortSignal,
  route?: string,
) {
  if (signal.aborted) throw new Error("TICKETS_LOAD_CANCELLED");
  const { ChamadosPage } = await import("./page");
  const { CustomerPortalDashboardPage } = await import("./portal-dashboard");
  if (signal.aborted) throw new Error("TICKETS_LOAD_CANCELLED");
  const adapters = await import("./route-workspaces");
  const routes = {
    "/chamados": adapters.InternalTicketsWorkspace,
    "/portal-cliente/chamados": adapters.PortalTicketsWorkspace,
    "/portal-cliente/dashboard": CustomerPortalDashboardPage,
  };
  const selected = route === undefined ? ChamadosPage : routes[route as keyof typeof routes];
  if (!selected) throw Error("TICKETS_ROUTE_NOT_DECLARED");
  if (signal.aborted) throw Error("TICKETS_LOAD_CANCELLED");
  return {
    id: ticketsManifest.id,
    version: ticketsManifest.version,
    hostAbi: 1,
    runtime,
    workspace: selected,
    portalDashboard: CustomerPortalDashboardPage,
  };
}
