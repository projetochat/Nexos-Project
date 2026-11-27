import { createFileRoute } from "@tanstack/react-router";
import { CentralModule } from "@/components/central-module";
import { TenantDetailPage } from "./admin.tenants.$tenantId";
export const Route = createFileRoute("/assinaturas_/tenants_/$tenantId")({
  component: () => (
    <CentralModule>
      <TenantDetailPage />
    </CentralModule>
  ),
});
