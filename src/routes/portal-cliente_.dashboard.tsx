import { createFileRoute } from "@tanstack/react-router";
import { CustomerPortalDashboardPage } from "@/modules/tickets/portal-dashboard";
export const Route = createFileRoute("/portal-cliente_/dashboard")({
  head: () => ({ meta: [{ title: "Trixus | App" }] }),
  component: CustomerPortalDashboardPage,
});
