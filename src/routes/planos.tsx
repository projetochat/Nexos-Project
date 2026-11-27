import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/planos")({
  beforeLoad: ({ search, location }) => {
    throw redirect({
      href: "/assinaturas/planos" + location.pathname.slice(7) + location.searchStr,
      replace: true,
    });
  },
});
