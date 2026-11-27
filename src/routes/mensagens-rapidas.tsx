import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/mensagens-rapidas")({
  beforeLoad: ({ search, location }) => {
    throw redirect({
      href: "/cadastros/mensagens-rapidas" + location.pathname.slice(18) + location.searchStr,
      replace: true,
    });
  },
});
