import { useParams, useSearch } from "@tanstack/react-router";
import { ConversationPage } from "./conversation";
import { HistoricoPage } from "./history";

/** Adapters use the host's existing validated route; no second router or session. */
export function ConversationWorkspace() {
  const { conversationId } = useParams({ from: "/chat/$conversationId" });
  return <ConversationPage conversationId={conversationId} />;
}

export function HistoryWorkspace() {
  const { conversationId } = useSearch({ from: "/chat/historico-conversas" });
  return <HistoricoPage initialConversationId={conversationId} />;
}
