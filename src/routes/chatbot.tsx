import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/chatbot")({
  beforeLoad: ({ search, location }) => {
    throw redirect({
      href: "/cadastros/fluxo-bot" + location.pathname.slice(8) + location.searchStr,
      replace: true,
    });
  },
});
