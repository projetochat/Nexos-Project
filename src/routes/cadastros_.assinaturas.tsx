import { OPERATIONAL_CONTEXT_PATHS } from "@/lib/screen-context-paths";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { OperationalSubscriptionsRoute } from "./assinaturas";
import type { CommercialKind } from "@/modules/subscriptions/api";
export const Route = createFileRoute("/cadastros_/assinaturas")({
  validateSearch: (s: Record<string, unknown>): { tab?: CommercialKind } => ({
    tab:
      s.tab === "products" || s.tab === "plans" || s.tab === "contracts" || s.tab === "invoices"
        ? s.tab
        : undefined,
  }),
  beforeLoad: ({ search }) => {
    if (search.tab) throw redirect({ to: OPERATIONAL_CONTEXT_PATHS[search.tab], replace: true });
  },
  component: OperationalSubscriptionsRoute,
});
