import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/agendamentos")({
  beforeLoad: ({ search, location }) => {
    throw redirect({
      href: "/chat/agendamentos" + location.pathname.slice(13) + location.searchStr,
      replace: true,
    });
  },
});
