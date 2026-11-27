import * as React from "react";
import {
  moduleSessionQueryKey,
  onUnifiedSessionContextBoundary,
  usePresentedSession,
} from "@/lib/unified-session-runtime";
import { SessionContextError } from "@/lib/session-context-coordinator";
export function ticketWorkspaceScope() {
  return JSON.stringify(moduleSessionQueryKey("tickets"));
}
/** Identity changes reset local forms as well as the host's request/query caches. */
export function useTicketWorkspaceScope() {
  usePresentedSession((state) => state.user);
  return React.useSyncExternalStore(
    onUnifiedSessionContextBoundary,
    ticketWorkspaceScope,
    () => "server",
  );
}
export function assertTicketWorkspaceScope(scope: string) {
  if (ticketWorkspaceScope() !== scope) throw new SessionContextError("SESSION_CONTEXT_CHANGED");
}
