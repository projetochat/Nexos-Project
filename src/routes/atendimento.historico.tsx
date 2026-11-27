import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/atendimento/historico")({
  head: () => ({ meta: [{ title: "Trixus | App" }] }),
  beforeLoad: () => {
    throw redirect({ to: "/chat/historico-conversas", search: { conversationId: undefined } });
  },
});
