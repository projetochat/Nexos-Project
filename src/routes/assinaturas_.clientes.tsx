import { createFileRoute } from "@tanstack/react-router";
import { ModuleCustomers } from "@/components/module-customers";
export const Route = createFileRoute("/assinaturas_/clientes")({
  validateSearch: (search: Record<string, unknown>): { customerId?: string } => ({
    ...(typeof search.customerId === "string" && /^[0-9a-f-]{36}$/i.test(search.customerId)
      ? { customerId: search.customerId }
      : {}),
  }),
  head: () => ({ meta: [{ title: "Trixus | App" }] }),
  component: CustomerPage,
});
function CustomerPage() {
  const { customerId } = Route.useSearch();
  return <ModuleCustomers module="subscriptions" selectedCustomerId={customerId} />;
}
