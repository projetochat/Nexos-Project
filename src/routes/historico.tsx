import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/historico")({
  beforeLoad: ({ search, location }) => {
    throw redirect({
      href: "/chat/historico-conversas" + location.pathname.slice(10) + location.searchStr,
      replace: true,
    });
  },
});
