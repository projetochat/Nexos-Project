import { createFileRoute } from "@tanstack/react-router";
import { TelemetryCustomers } from "@/modules/telemetry/customers";

export const Route = createFileRoute("/telemetria_/clientes")({
  validateSearch: (search: Record<string, unknown>): { customerId?: string } => ({
    ...(typeof search.customerId === "string" && /^[0-9a-f-]{36}$/i.test(search.customerId)
      ? { customerId: search.customerId }
      : {}),
  }),
  head: () => ({ meta: [{ title: "Trixus | App" }] }),
  component: TelemetryCustomerPage,
});

function TelemetryCustomerPage() {
  const { customerId } = Route.useSearch();
  return <TelemetryCustomers selectedCustomerId={customerId} />;
}
