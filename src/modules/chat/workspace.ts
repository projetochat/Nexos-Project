import type { PilotManifest, SharedPilotRuntime } from "@/lib/architecture-pilots/module-host";
export const chatManifest: PilotManifest = {
  schemaVersion: 1,
  id: "chat",
  version: "1.0.0",
  hostAbi: 1,
  routes: [
    "/chat",
    "/chat/kanban",
    "/chat/$conversationId",
    "/chat/historico-conversas",
    "/atendimento/historico",
    "/chat/filas",
    "/chat/grupos",
    "/chat/mensagens-rapidas",
    "/chat/instancias",
  ],
};
export async function loadChatWorkspace(
  runtime: SharedPilotRuntime,
  signal: AbortSignal,
  route?: string,
) {
  if (signal.aborted) throw Error("CHAT_LOAD_CANCELLED");
  const [inbox, conversation, history, queues, groups, connections, quickReplies] =
    await Promise.all([
      import("./inbox"),
      import("./conversation"),
      import("./history"),
      import("./queues"),
      import("./groups"),
      import("./connections"),
      import("./quick-replies"),
    ]);
  if (signal.aborted) throw Error("CHAT_LOAD_CANCELLED");
  const adapters = await import("./route-workspaces");
  const routes = {
    "/chat": inbox.InboxIndex,
    "/chat/kanban": inbox.InboxIndex,
    "/chat/$conversationId": adapters.ConversationWorkspace,
    "/chat/historico-conversas": adapters.HistoryWorkspace,
    "/chat/filas": queues.Page,
    "/chat/grupos": groups.GroupsPage,
    "/chat/instancias": connections.Page,
    "/chat/mensagens-rapidas": quickReplies.QuickRepliesPage,
  };
  const selected = route === undefined ? inbox.InboxIndex : routes[route as keyof typeof routes];
  if (!selected) throw Error("CHAT_ROUTE_REQUIRES_HOST_REDIRECT_OR_IS_UNDECLARED");
  if (signal.aborted) throw Error("CHAT_LOAD_CANCELLED");
  return {
    id: chatManifest.id,
    version: chatManifest.version,
    hostAbi: 1,
    runtime,
    workspace: selected,
    pages: {
      inbox: inbox.InboxIndex,
      conversation: conversation.ConversationPage,
      history: history.HistoricoPage,
      queues: queues.Page,
      groups: groups.GroupsPage,
      connections: connections.Page,
      quickReplies: quickReplies.QuickRepliesPage,
    },
  };
}
