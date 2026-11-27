import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/controle-tenants")({
  beforeLoad: ({ location }) => {
    throw redirect({ href: "/assinaturas/tenants" + location.searchStr, replace: true });
  },
});
