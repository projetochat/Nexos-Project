import { createFileRoute } from "@tanstack/react-router";
import { CentralModule } from "@/components/central-module";
import { PlanosAdmin } from "./admin.planos";
export const Route = createFileRoute("/assinaturas_/planos")({
  component: () => (
    <CentralModule>
      <PlanosAdmin />
    </CentralModule>
  ),
});
