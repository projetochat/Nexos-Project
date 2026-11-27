import { createFileRoute } from "@tanstack/react-router";
import { OperationalSubscriptionsRoute } from "./assinaturas";
import { ProductsPage } from "./admin.produtos";
import { CentralModule } from "@/components/central-module";
import { hasCentralAccess } from "@/lib/central-module";
import { usePresentedSession } from "@/lib/unified-session-runtime";
export const Route = createFileRoute("/cadastros_/assinaturas-produtos")({
  component: ProductsRoute,
});
export function ProductsRoute() {
  const user = usePresentedSession((state) => state.user);
  return hasCentralAccess(user?.permissions, user?.roleKey) ? (
    <CentralModule authorizationPath="/assinaturas/produtos">
      <ProductsPage />
    </CentralModule>
  ) : (
    <OperationalSubscriptionsRoute section="products" />
  );
}
