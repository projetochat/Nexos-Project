import {
  captureUnifiedSessionRequestGuard,
  moduleSessionQueryKey,
} from "@/lib/unified-session-runtime";
import { useQuery } from "@tanstack/react-query";
import {
  connectedConnectionOptions,
  connectedEvolutionConnections,
  selectableConnections,
} from "@/lib/connection-options";
import { connectionsApi } from "@/lib/trixus-api";

export const MESSAGING_CONNECTIONS_QUERY_KEY = ["trixus", "chat-messaging-connections"] as const;

export function useConnectedMessagingConnections(
  options: { enabled?: boolean; includeMeta?: boolean } = {},
) {
  const query = useQuery({
    queryKey: [...MESSAGING_CONNECTIONS_QUERY_KEY, ...moduleSessionQueryKey("chat")],
    queryFn: async () => {
      const current = captureUnifiedSessionRequestGuard();
      const result = await connectionsApi.listChatScope();
      current();
      return result;
    },
    enabled: options.enabled ?? true,
    staleTime: 60_000,
    refetchOnMount: true,
  });
  const allConnections = selectableConnections(query.data ?? []);

  const connected = options.includeMeta
    ? allConnections.filter(
        (c) =>
          ["evolution", "meta_cloud"].includes(c.providerType) &&
          c.status === "connected" &&
          c.serviceEnabled !== false,
      )
    : connectedEvolutionConnections(allConnections);
  return {
    ...query,
    allConnections,
    connectedConnections: connected,
    connectionOptions: options.includeMeta
      ? connected.map((connection) => ({
          id: connection.id,
          value: connection.externalReference ?? connection.name,
          label: connection.name,
          connection,
        }))
      : connectedConnectionOptions(allConnections),
  };
}
