import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/admin/controle-tenants")({
  beforeLoad: () => {
    throw redirect({ to: "/assinaturas/tenants", replace: true });
  },
});
