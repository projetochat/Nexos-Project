import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/monitoramento")({
  beforeLoad: ({ search, location }) => {
    throw redirect({
      href: "/configuracoes/monitoramento" + location.pathname.slice(14) + location.searchStr,
      replace: true,
    });
  },
});
