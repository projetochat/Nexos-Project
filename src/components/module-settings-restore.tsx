import { GeneralSettingsRestore } from "./general-settings-restore";
import { usePresentedSession } from "@/lib/unified-session-runtime";
import { tenantModules, useTenantEntitlements } from "@/hooks/use-tenant-entitlements";
import type { RestoreScope } from "@/lib/general-settings-restore";
export function ModuleSettingsRestore({ scope }: { scope: RestoreScope }) {
  const user = usePresentedSession((state) => state.user);
  const entitlements = useTenantEntitlements();
  const modules = tenantModules(
    entitlements.data?.features,
    !!entitlements.data && !entitlements.isError,
  );
  if (
    !user?.id ||
    !user.empresaId ||
    user.roleKey === "customer_portal" ||
    !user.permissions?.includes(
      (
        {
          general: "settings.manage",
          chat: "chat.configure",
          tickets: "tickets.configure",
          telemetry: "telemetry.settings.configure",
          subscriptions: "platform.settings.update",
        } as const
      )[scope],
    )
  )
    return null;
  if (scope !== "general" && !modules[scope]) return null;
  return (
    <GeneralSettingsRestore
      scope={scope}
      user={{
        id: user.id,
        empresaId: user.empresaId,
        roleKey: user.roleKey,
        permissions: user.permissions,
      }}
      modules={modules}
      disabled={entitlements.isPending || entitlements.isError}
    />
  );
}
