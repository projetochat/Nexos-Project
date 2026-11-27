import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/campanhas")({
  beforeLoad: ({ search, location }) => {
    throw redirect({
      href: "/chat/campanhas" + location.pathname.slice(10) + location.searchStr,
      replace: true,
    });
  },
});
