import { authorizedWorkspaceCode } from "@/lib/authorized-workspace-code";
import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTenantEntitlements, tenantModules } from "@/hooks/use-tenant-entitlements";
import {
  usePresentedSession,
  captureUnifiedSessionRequestGuard,
  moduleSessionQueryKey,
} from "@/lib/unified-session-runtime";
import { currentIndependentUiSnapshot } from "@/lib/independent-ui/runtime";
import { preloadIndependentUiComponent } from "@/lib/independent-ui/component";
import {
  useChatFilterConfiguration,
  useChatContactFilterCatalog,
} from "@/hooks/use-chat-filter-configuration";
import { useConnectedMessagingConnections } from "@/lib/use-connected-messaging-connections";
import { crmApi } from "@/lib/trixus-api";
export function AuthenticatedWorkspaceWarmup({ children }: { children?: React.ReactNode }) {
  const user = usePresentedSession((state) => state.user);
  const permissions = user?.permissions ?? [];
  const hydrated = usePresentedSession((state) => state.hydrated);
  const entitlement = useTenantEntitlements(
    hydrated && !!user?.empresaId && user.roleKey !== "customer_portal",
  );
  const modules = tenantModules(
    entitlement.data?.features,
    !!entitlement.data && !entitlement.isError,
  );
  const enabled =
    hydrated &&
    !!user?.empresaId &&
    user.roleKey !== "customer_portal" &&
    !!entitlement.data &&
    !entitlement.isError;
  const chat =
    enabled &&
    modules.chat &&
    permissions.some((p) =>
      ["conversations.read", "chat.read", "history.read", "chat.configure"].includes(p),
    );
  const configuration = useChatFilterConfiguration("chat", chat);
  useChatContactFilterCatalog("chat", chat);
  useConnectedMessagingConnections({
    enabled: chat && configuration.data?.configuration.instances === true,
  });
  useQuery({
    queryKey: ["trixus", "customers", "all", ...moduleSessionQueryKey("chat")],
    enabled:
      chat &&
      configuration.data?.configuration.customers === true &&
      permissions.includes("contacts.read"),
    staleTime: 60_000,
    queryFn: async () => {
      const current = captureUnifiedSessionRequestGuard();
      const result = await crmApi.listCustomers({ pageSize: 100 });
      current();
      return result;
    },
  });
  const warmupSnapshot = React.useRef({ user, permissions, modules });
  warmupSnapshot.current = { user, permissions, modules };
  const fingerprint = [
    user?.id,
    user?.empresaId,
    user?.roleKey,
    [...permissions].sort().join(","),
    JSON.stringify(modules),
  ].join(":");
  React.useEffect(() => {
    const { user, permissions, modules } = warmupSnapshot.current;
    if (!enabled || !user) return;
    let cancelled = false;
    const run = async () => {
      const jobs: Array<() => Promise<unknown>> = [];
      try {
        const snapshot = currentIndependentUiSnapshot();
        const allowed = authorizedWorkspaceCode(permissions, modules);
        for (const [domain, item] of Object.entries(snapshot.modules))
          if (allowed[domain])
            for (const name of item.exports)
              jobs.push(() => preloadIndependentUiComponent(snapshot, domain, name));
      } catch {
        /* Unbundled DEV uses the normal route graph. */
      }
      let next = 0;
      const worker = async () => {
        while (!cancelled && next < jobs.length) {
          const job = jobs[next++];
          try {
            await job();
          } catch {
            /* Route remains retryable by its existing boundary. */
          }
        }
      };
      await Promise.all([worker(), worker()]);
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [enabled, fingerprint]);
  // Prefetch is optional background work; route and backend guards remain authoritative.
  return <>{children}</>;
}
