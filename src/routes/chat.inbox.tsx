import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/chat/inbox")({
  beforeLoad: ({ location }) => {
    throw redirect({
      href: "/chat" + location.pathname.slice("/chat/inbox".length) + location.searchStr,
      replace: true,
    });
  },
});
