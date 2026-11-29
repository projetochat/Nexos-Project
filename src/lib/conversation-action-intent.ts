/** A short-lived intent from an explicit list action; never persisted or accepted from a URL. */
export type ConversationActionIntent = "start" | "close" | "transfer";
let pending: {
  scope: string;
  conversationId: string;
  action: ConversationActionIntent;
  expires: number;
} | null = null;
let revision = 0;
const listeners = new Set<() => void>();
export function requestConversationAction(
  scope: string,
  conversationId: string,
  action: ConversationActionIntent,
) {
  pending = { scope, conversationId, action, expires: Date.now() + 30000 };
  revision++;
  for (const listener of listeners) listener();
}
export function takeConversationAction(
  scope: string,
  conversationId: string,
  options: { startReady?: boolean } = {},
) {
  if (!pending || pending.scope !== scope || pending.conversationId !== conversationId) return null;
  if (pending.expires <= Date.now()) {
    pending = null;
    return null;
  }
  if (pending.action === "start" && options.startReady === false) return null;
  const value = pending;
  pending = null;
  return value.action;
}
export function subscribeConversationAction(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export function conversationActionRevision() {
  return revision;
}
