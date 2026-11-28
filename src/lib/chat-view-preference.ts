import * as React from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
/** The URL is the single source of truth; refresh and shared links retain the view. */
export function useChatKanbanPreference(_userId?: string, _tenantId?: string) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const navigate = useNavigate();
  const update = React.useCallback(
    (next: boolean) => {
      void navigate({ to: next ? "/chat/kanban" : "/chat" });
    },
    [navigate],
  );
  return [pathname === "/chat/kanban", update] as const;
}

/** Legacy key retained only for callers reading an older preference; routing no longer uses it. */
export function chatViewPreferenceKey(userId?: string, tenantId?: string) {
  return userId && tenantId
    ? `trixus:chat-view:${encodeURIComponent(tenantId)}:${encodeURIComponent(userId)}`
    : null;
}
