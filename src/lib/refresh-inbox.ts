import type { QueryClient } from "@tanstack/react-query";
export async function refreshInboxData(
  queryClient: QueryClient,
  listQueryKey: readonly unknown[],
  activeId?: string,
) {
  await Promise.all([
    queryClient.refetchQueries(
      {
        queryKey: listQueryKey,
        exact: true,
        type: "active",
      },
      { throwOnError: true },
    ),
    ...(activeId
      ? [
          queryClient.refetchQueries(
            {
              queryKey: ["trixus", "conversations", activeId],
              exact: false,
              type: "active",
            },
            { throwOnError: true },
          ),
          queryClient.refetchQueries(
            {
              queryKey: ["trixus", "messages", activeId],
              exact: false,
              type: "active",
            },
            { throwOnError: true },
          ),
        ]
      : []),
  ]);
  if (activeId && typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(CONVERSATION_REFRESHED_EVENT, { detail: { conversationId: activeId } }),
    );
  }
}

export const CONVERSATION_REFRESHED_EVENT = "trixus:conversation-refreshed";
