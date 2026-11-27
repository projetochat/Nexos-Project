import { createFileRoute } from "@tanstack/react-router";
import { HistoricoPage } from "./-historico-page";
export const Route = createFileRoute("/chat/historico-conversas/$conversationId")({
  component: HistoryConversation,
});
function HistoryConversation() {
  return <HistoricoPage initialConversationId={Route.useParams().conversationId} />;
}
