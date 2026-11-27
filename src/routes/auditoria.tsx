import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/auditoria")({
  beforeLoad: ({ search, location }) => {
    throw redirect({
      href: "/configuracoes/auditoria" + location.pathname.slice(10) + location.searchStr,
      replace: true,
    });
  },
});
