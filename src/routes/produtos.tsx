import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/produtos")({
  beforeLoad: ({ search, location }) => {
    throw redirect({
      href: "/assinaturas/produtos" + location.pathname.slice(9) + location.searchStr,
      replace: true,
    });
  },
});
