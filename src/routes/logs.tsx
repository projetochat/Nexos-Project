import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/logs")({
  beforeLoad: ({ search, location }) => {
    throw redirect({
      href: "/configuracoes/logs" + location.pathname.slice(5) + location.searchStr,
      replace: true,
    });
  },
});
