import { useQuery } from "@tanstack/react-query";
import {
  usePresentedSession as useSession,
  captureUnifiedSessionRequestGuard,
  refreshPresentedSessionAuthorization,
} from "@/lib/unified-session-runtime";
import { organizationApi } from "@/lib/trixus-api";

export type TenantModuleKey = "chat" | "campaigns" | "tickets" | "subscriptions" | "telemetry";

const SAFE_DEFAULT_MODULES: Record<TenantModuleKey, boolean> = {
  chat: true,
  campaigns: false,
  tickets: false,
  subscriptions: false,
  telemetry: false,
};

/** Active-tab convergence budget; same duration as existing entitlement freshness, not a capacity claim. */
export const TENANT_ENTITLEMENTS_REFRESH_MS = 60_000;

export function useTenantEntitlements(enabled = true) {
  const tenantId = useSession((state) => state.user?.empresaId);
  const userId = useSession((state) => state.user?.id);
  return useQuery({
    queryKey: ["trixus", "tenant-entitlements", tenantId ?? null, userId ?? null],
    queryFn: async () => {
      const assertCurrent = captureUnifiedSessionRequestGuard();
      const result = await organizationApi.entitlements();
      assertCurrent();
      if (tenantId && userId) await refreshPresentedSessionAuthorization({ userId, tenantId });
      assertCurrent();
      return result;
    },
    staleTime: TENANT_ENTITLEMENTS_REFRESH_MS,
    refetchInterval: enabled ? TENANT_ENTITLEMENTS_REFRESH_MS : false,
    refetchIntervalInBackground: false,
    enabled,
  });
}

export function tenantModules(
  features: Record<string, boolean> | undefined,
  resolved = true,
): Record<TenantModuleKey, boolean> {
  if (!resolved)
    return {
      chat: false,
      campaigns: false,
      tickets: false,
      subscriptions: false,
      telemetry: false,
    };
  if (!features) return SAFE_DEFAULT_MODULES;
  return {
    chat: features.chat !== false,
    campaigns: features.chat !== false,
    tickets: features.tickets === true,
    subscriptions: features.subscriptions === true,
    telemetry: features.telemetry === true,
  };
}

export function modulePermissionGroups<T extends { items: Array<{ id: string }> }>(
  groups: T[],
  modules: {
    chat: boolean;
    campaigns: boolean;
    tickets: boolean;
    subscriptions?: boolean;
    telemetry?: boolean;
  },
): T[] {
  const chatPrefixes = [
    "conversations.",
    "messages.",
    "leads.",
    "groups.",
    "history.",
    "chat.",
    "schedules.",
    "bot_flows.",
    "automations.",
  ];
  return groups
    .map((group) => ({
      ...group,
      items: group.items.filter(({ id }) => {
        if (!modules.chat && chatPrefixes.some((prefix) => id.startsWith(prefix))) return false;
        if (!modules.chat && (id.startsWith("connections.") || id.startsWith("dashboard.")))
          return false;
        if ((!modules.chat || !modules.campaigns) && id.startsWith("campaigns.")) return false;
        if (!modules.subscriptions && id.startsWith("subscriptions.")) return false;
        if (!modules.telemetry && id.startsWith("telemetry.")) return false;
        if (!modules.tickets && id.startsWith("tickets.")) return false;
        if (
          !modules.chat &&
          !modules.tickets &&
          !modules.telemetry &&
          !modules.subscriptions &&
          id.startsWith("ai_agents.")
        )
          return false;
        return true;
      }),
    }))
    .filter((group) => group.items.length > 0);
}
