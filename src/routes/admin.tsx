import { createFileRoute, Outlet } from "@tanstack/react-router";
import { CentralModule } from "@/components/central-module";

export const Route = createFileRoute("/admin")({
  head: () => ({ meta: [{ title: "Trixus | App" }] }),
  component: () => (
    <CentralModule>
      <Outlet />
    </CentralModule>
  ),
});
