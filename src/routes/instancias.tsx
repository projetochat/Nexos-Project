import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/instancias")({
  beforeLoad: ({ search, location }) => {
    throw redirect({
      href: "/cadastros/instancias" + location.pathname.slice(11) + location.searchStr,
      replace: true,
    });
  },
});
