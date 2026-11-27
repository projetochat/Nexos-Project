import { createFileRoute } from "@tanstack/react-router";
import { CentralModule } from "@/components/central-module";
import { FinanceiroAdmin } from "./admin.financeiro";
export const Route = createFileRoute("/assinaturas_/financeiro")({
  component: () => (
    <CentralModule>
      <FinanceiroAdmin />
    </CentralModule>
  ),
});
