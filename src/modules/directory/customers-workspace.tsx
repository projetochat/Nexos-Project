import { useSearch } from "@tanstack/react-router";
import { ClientesPage } from "./customers";
/** Uses the existing host route, router and validated search; never creates a second router. */
export function CustomersWorkspace() {
  const { customerId } = useSearch({ from: "/cadastros_/clientes" });
  return <ClientesPage selectedCustomerId={customerId} />;
}
