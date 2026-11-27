import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/filas")({
  beforeLoad: ({ search, location }) => {
    throw redirect({
      href: "/chat/filas" + location.pathname.slice(6) + location.searchStr,
      replace: true,
    });
  },
});
