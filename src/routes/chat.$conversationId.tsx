import { createFileRoute } from "@tanstack/react-router";
import { ConversationPage } from "@/modules/chat/conversation";
export const Route = createFileRoute("/chat/$conversationId")({ component: ConversationRoute });

function ConversationRoute() {
  const { conversationId } = Route.useParams();
  return <ConversationPage conversationId={conversationId} />;
}
export { MessageBubble, ContactPanel } from "@/modules/chat/conversation";
