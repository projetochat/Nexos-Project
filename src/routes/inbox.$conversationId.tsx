import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/inbox/$conversationId")({
  beforeLoad: ({ params, location }) => {
    throw redirect({
      href: "/chat/" + encodeURIComponent(params.conversationId) + location.searchStr,
      replace: true,
    });
  },
});
