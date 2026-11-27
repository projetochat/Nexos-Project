import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/cadastros_/grupos-whatsapp")({
  beforeLoad: ({ location }) => {
    throw redirect({ href: "/cadastros/gerenciar-grupos" + location.searchStr, replace: true });
  },
});
