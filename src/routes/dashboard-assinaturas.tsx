import { createFileRoute } from "@tanstack/react-router";
import { DashboardHubView } from "./index";
import { normalizePlatformDashboardSearch } from "@/lib/platform-dashboard-search";
export const Route = createFileRoute("/dashboard-assinaturas")({
  validateSearch: normalizePlatformDashboardSearch,
  head: () => ({ meta: [{ title: "Trixus | App" }] }),
  component: DashboardRoute,
});
function DashboardRoute() {
  return (
    <DashboardHubView
      fixedDashboard="subscriptions"
      search={{ ...Route.useSearch(), dashboard: "subscriptions" }}
    />
  );
}
