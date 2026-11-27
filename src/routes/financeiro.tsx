import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/financeiro")({
  beforeLoad: ({ search, location }) => {
    throw redirect({
      href: "/assinaturas/financeiro" + location.pathname.slice(11) + location.searchStr,
      replace: true,
    });
  },
});
