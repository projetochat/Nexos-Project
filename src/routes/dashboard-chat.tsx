import { createFileRoute } from "@tanstack/react-router";
import { DashboardHubView } from "./index";
import { normalizePlatformDashboardSearch } from "@/lib/platform-dashboard-search";
export const Route = createFileRoute("/dashboard-chat")({
  validateSearch: normalizePlatformDashboardSearch,
  head: () => ({ meta: [{ title: "Trixus | App" }] }),
  component: DashboardRoute,
});
function DashboardRoute() {
  return (
    <DashboardHubView fixedDashboard="chat" search={{ ...Route.useSearch(), dashboard: "chat" }} />
  );
}
