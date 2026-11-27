import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/suporte")({
  beforeLoad: ({ search, location }) => {
    throw redirect({
      href: "/assinaturas/suporte" + location.pathname.slice(8) + location.searchStr,
      replace: true,
    });
  },
});
