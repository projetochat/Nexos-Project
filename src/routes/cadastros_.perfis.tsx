import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/cadastros_/perfis")({
  beforeLoad: ({ location }) => {
    throw redirect({ href: "/cadastros/perfis-acesso" + location.searchStr, replace: true });
  },
});
