import { usePresentedSession } from "@/lib/unified-session-runtime";
import { tenantModules, useTenantEntitlements } from "@/hooks/use-tenant-entitlements";
export function useTelemetryAccess(permission = "telemetry.read") {
  const user = usePresentedSession((s) => s.user);
  const entitlement = useTenantEntitlements();
  const licensed = tenantModules(
    entitlement.data?.features,
    Boolean(entitlement.data) && !entitlement.isError,
  ).telemetry;
  return {
    user,
    licensed,
    allowed:
      licensed &&
      user?.roleKey !== "customer_portal" &&
      user?.permissions?.includes(permission) === true,
    pending: entitlement.isPending,
    key: `${user?.empresaId ?? ""}:${user?.id ?? ""}`,
  };
}
