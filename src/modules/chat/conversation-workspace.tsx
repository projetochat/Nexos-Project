import type { ReactNode } from "react";
/** Keep the sidebar in the same React slot while conversation content loads or changes. */
export function ConversationWorkspace({
  children,
  sidebar,
}: {
  children: ReactNode;
  sidebar: ReactNode;
}) {
  return (
    <div className="relative flex h-full min-h-0 w-full min-w-0 flex-1">
      {children}
      {sidebar}
    </div>
  );
}
