import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/assinaturas_/controle-tenants")({
  beforeLoad: () => {
    throw redirect({ to: "/assinaturas/tenants", replace: true });
  },
});
