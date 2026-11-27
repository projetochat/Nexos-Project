import { createFileRoute } from "@tanstack/react-router";
import { OperationalSubscriptionsRoute } from "./assinaturas";
export const Route = createFileRoute("/cadastros_/assinaturas-contratos")({
  component: () => <OperationalSubscriptionsRoute section="contracts" />,
});
