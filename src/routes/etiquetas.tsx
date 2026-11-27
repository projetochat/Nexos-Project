import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/etiquetas")({
  beforeLoad: ({ search, location }) => {
    throw redirect({
      href: "/cadastros/etiquetas" + location.pathname.slice(10) + location.searchStr,
      replace: true,
    });
  },
});
