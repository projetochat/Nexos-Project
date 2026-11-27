import * as React from "react";

const changedEvent = "trixus-chat-view-preference";
export function chatViewPreferenceKey(userId?: string, tenantId?: string) {
  return userId && tenantId
    ? `trixus:chat-view:${encodeURIComponent(tenantId)}:${encodeURIComponent(userId)}`
    : null;
}
export function useChatKanbanPreference(userId?: string, tenantId?: string) {
  const key = chatViewPreferenceKey(userId, tenantId);
  const read = React.useCallback(() => {
    if (!key || typeof window === "undefined") return false;
    try {
      return window.localStorage.getItem(key) === "kanban";
    } catch {
      return false;
    }
  }, [key]);
  const [state, setState] = React.useState(() => ({ key, value: read() }));
  const value = state.key === key ? state.value : read();
  React.useEffect(() => {
    setState({ key, value: read() });
    const storage = (event: StorageEvent) => {
      if (event.key === key || event.key === null) setState({ key, value: read() });
    };
    const changed = (event: Event) => {
      const detail = (event as CustomEvent<{ key: string; value: boolean }>).detail;
      if (detail?.key === key) setState({ key, value: detail.value });
    };
    window.addEventListener("storage", storage);
    window.addEventListener(changedEvent, changed);
    return () => {
      window.removeEventListener("storage", storage);
      window.removeEventListener(changedEvent, changed);
    };
  }, [key, read]);
  const update = React.useCallback(
    (next: boolean) => {
      if (!key) return;
      try {
        window.localStorage.setItem(key, next ? "kanban" : "chat");
      } catch {
        /* Preserve usable in-memory selection. */
      }
      setState({ key, value: next });
      window.dispatchEvent(new CustomEvent(changedEvent, { detail: { key, value: next } }));
    },
    [key],
  );
  return [value, update] as const;
}
