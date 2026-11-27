import { createFileRoute } from "@tanstack/react-router";
import { CentralModule } from "@/components/central-module";
import { SuporteAdmin } from "./admin.suporte";
export const Route = createFileRoute("/assinaturas_/suporte")({
  component: () => (
    <CentralModule>
      <SuporteAdmin />
    </CentralModule>
  ),
});
