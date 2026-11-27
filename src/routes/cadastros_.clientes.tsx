import { createFileRoute } from "@tanstack/react-router";
import { ClientesPage as CustomerWorkspace } from "@/modules/directory/customers";
export const Route = createFileRoute("/cadastros_/clientes")({
  validateSearch: (search: Record<string, unknown>): { customerId?: string } => ({
    ...(typeof search.customerId === "string" && /^[0-9a-f-]{36}$/i.test(search.customerId)
      ? { customerId: search.customerId }
      : {}),
  }),
  head: () => ({ meta: [{ title: "Trixus | App" }] }),
  component: ClientesPage,
});

export function ClientesPage() {
  const { customerId } = Route.useSearch();
  return <CustomerWorkspace selectedCustomerId={customerId} />;
}
