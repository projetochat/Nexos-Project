import { createFileRoute } from "@tanstack/react-router";
import { CentralModule } from "@/components/central-module";
import { TenantsAdmin } from "./admin.tenants";
export const Route = createFileRoute("/assinaturas_/tenants")({
  component: () => (
    <CentralModule>
      <TenantsAdmin />
    </CentralModule>
  ),
});
