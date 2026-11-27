import * as React from "react";
import { OPERATIONAL_CONTEXT_PATHS } from "@/lib/screen-context-paths";
import { AssinaturasAdmin } from "./admin.assinaturas";
import { CentralModule } from "@/components/central-module";
import { canAccessCentralRoute } from "@/lib/central-module";
import { usePresentedSession } from "@/lib/unified-session-runtime";
import { createFileRoute, useSearch, useNavigate } from "@tanstack/react-router";
import { SubscriptionsPage } from "@/modules/subscriptions/page";
import type { CommercialKind } from "@/modules/subscriptions/api";
export const Route = createFileRoute("/assinaturas")({
  head: () => ({ meta: [{ title: "Trixus | App" }] }),
  validateSearch: (search): { tab?: CommercialKind } => ({
    tab:
      search.tab === "products" ||
      search.tab === "plans" ||
      search.tab === "contracts" ||
      search.tab === "invoices"
        ? search.tab
        : undefined,
  }),
  component: SubscriptionsRoute,
});
export function SubscriptionsRoute() {
  const user = usePresentedSession((s) => s.user);
  if (canAccessCentralRoute("/assinaturas", user?.permissions, user?.roleKey))
    return (
      <CentralModule>
        <AssinaturasAdmin />
      </CentralModule>
    );
  return <OperationalSubscriptionsRoute />;
}
export function OperationalSubscriptionsRoute({ section }: { section?: CommercialKind } = {}) {
  const { tab } = useSearch({ strict: false }) as { tab?: CommercialKind };
  const navigate = useNavigate();
  React.useEffect(() => {
    if (tab && !section) void navigate({ to: OPERATIONAL_CONTEXT_PATHS[tab], replace: true });
  }, [tab, section, navigate]);
  return (
    <SubscriptionsPage
      section={section ?? tab}
      onSectionChange={(next) => void navigate({ to: OPERATIONAL_CONTEXT_PATHS[next] })}
    />
  );
}
