import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/automacoes")({
  beforeLoad: ({ search, location }) => {
    throw redirect({
      href: "/cadastros/automacoes" + location.pathname.slice(11) + location.searchStr,
      replace: true,
    });
  },
});
