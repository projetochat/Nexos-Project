import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/tenants_/$tenantId")({
  beforeLoad: ({ params, location }) => {
    throw redirect({
      href: "/assinaturas/tenants/" + encodeURIComponent(params.tenantId) + location.searchStr,
      replace: true,
    });
  },
});
