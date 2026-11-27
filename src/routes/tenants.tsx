import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/tenants")({
  beforeLoad: ({ search, location }) => {
    throw redirect({
      href: "/assinaturas/tenants" + location.pathname.slice(8) + location.searchStr,
      replace: true,
    });
  },
});
