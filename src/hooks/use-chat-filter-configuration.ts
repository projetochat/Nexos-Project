import { useQuery } from "@tanstack/react-query";
import {
  captureUnifiedSessionRequestGuard,
  moduleSessionQueryKey,
  usePresentedSession,
} from "@/lib/unified-session-runtime";
import {
  getChatContactFilterCatalog,
  getChatFilterSettings,
} from "@/lib/chat-filter-configuration";
export const chatFilterConfigurationKey = () => [
  "trixus",
  "chat-filter-configuration",
  ...moduleSessionQueryKey("chat"),
];
export function useChatFilterConfiguration(context: "chat" | "contacts" = "chat", enabled = true) {
  const user = usePresentedSession((s) => s.user);
  const permissions = user?.permissions ?? [];
  return useQuery({
    queryKey:
      context === "contacts"
        ? [...chatFilterConfigurationKey(), context]
        : chatFilterConfigurationKey(),
    enabled:
      enabled &&
      !!user?.empresaId &&
      user.roleKey !== "customer_portal" &&
      (context === "contacts"
        ? permissions.includes("contacts.read")
        : permissions.some((p) =>
            ["chat.configure", "conversations.read", "chat.read", "history.read"].includes(p),
          )),
    retry: false,
    staleTime: 60_000,
    refetchInterval: 60_000,
    queryFn: async ({ signal }) => {
      const assertCurrent = captureUnifiedSessionRequestGuard();
      const result = await getChatFilterSettings(signal, context);
      assertCurrent();
      return result;
    },
  });
}

export function useChatContactFilterCatalog(context: "chat" | "contacts" = "chat", enabled = true) {
  const user = usePresentedSession((s) => s.user);
  return useQuery({
    queryKey: [
      "trixus",
      "chat-contact-filter-catalog",
      context,
      ...moduleSessionQueryKey("chat"),
      [...(user?.permissions ?? [])].sort().join(","),
    ],
    enabled:
      enabled &&
      !!user?.empresaId &&
      user.roleKey !== "customer_portal" &&
      (context === "contacts"
        ? (user.permissions ?? []).includes("contacts.read")
        : (user.permissions ?? []).some((p) =>
            ["chat.configure", "conversations.read", "chat.read", "history.read"].includes(p),
          )),
    retry: false,
    staleTime: 60_000,
    refetchInterval: 60_000,
    queryFn: async ({ signal }) => {
      const assertCurrent = captureUnifiedSessionRequestGuard();
      const result = await getChatContactFilterCatalog(signal, context);
      assertCurrent();
      return result;
    },
  });
}
