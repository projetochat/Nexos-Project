import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/chat/historico-conversas")({
  validateSearch: (search) => ({
    conversationId:
      typeof search.conversationId === "string" && search.conversationId.trim()
        ? search.conversationId
        : undefined,
  }),
  beforeLoad: ({ search }) => {
    if (search.conversationId)
      throw redirect({
        to: "/chat/historico-conversas/$conversationId",
        params: { conversationId: search.conversationId },
        search: { conversationId: undefined },
        replace: true,
      });
  },
  component: Outlet,
});
