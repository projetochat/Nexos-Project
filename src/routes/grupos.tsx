import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/grupos")({
  beforeLoad: ({ search, location }) => {
    throw redirect({
      href: "/cadastros/gerenciar-grupos" + location.pathname.slice(7) + location.searchStr,
      replace: true,
    });
  },
});
