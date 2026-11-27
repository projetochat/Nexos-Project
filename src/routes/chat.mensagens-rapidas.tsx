import { redirect, createFileRoute } from "@tanstack/react-router";
import { QuickRepliesPage } from "@/modules/chat/quick-replies";
export const Route = createFileRoute("/chat/mensagens-rapidas")({
  beforeLoad: ({ location }) => {
    throw redirect({ href: "/cadastros/mensagens-rapidas" + location.searchStr, replace: true });
  },
  component: QuickRepliesPage,
  head: () => ({
    meta: [
      { title: "Trixus | App" },
      {
        name: "description",
        content: "Atalhos de mensagens rápidas para agilizar respostas no atendimento.",
      },
    ],
  }),
});
export { QuickReplyEditor } from "@/modules/chat/quick-replies";
