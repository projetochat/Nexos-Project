import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/inbox")({
  beforeLoad: ({ search, location }) => {
    throw redirect({
      href: "/chat" + location.pathname.slice(6) + location.searchStr,
      replace: true,
    });
  },
});
