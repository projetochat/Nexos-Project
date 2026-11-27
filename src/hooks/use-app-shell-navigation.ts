import { useRouterState } from "@tanstack/react-router";
import { usePresentedSession } from "@/lib/unified-session-runtime";
import { useSession } from "@/lib/session";
import { tenantModules, useTenantEntitlements } from "@/hooks/use-tenant-entitlements";
import { useMenuLayout } from "@/hooks/use-menu-layout";
import {
  adminGroups,
  filterAdminGroupsByPermissions,
  useConfiguredAdminGroups,
} from "@/lib/app-shell-menu";
import { registrationGroups } from "@/lib/registration-catalog";
import { registrationGroupsWithMenuFallback } from "@/lib/menu-registration-fallback";
import { showHubReturn, pageNavigationOrigin } from "@/lib/page-navigation-origin";
export function useRegistrationGroupsWithMenuFallback(query: string) {
  const user = usePresentedSession((s) => s.user);
  const entitlements = useTenantEntitlements();
  const modules = tenantModules(entitlements.data?.features, entitlements.isSuccess);
  const { layout } = useMenuLayout();
  const authorizedMenu =
    user?.roleKey === "customer_portal"
      ? []
      : filterAdminGroupsByPermissions(adminGroups, user?.permissions, modules);
  return registrationGroupsWithMenuFallback(
    registrationGroups(user?.permissions, modules),
    authorizedMenu,
    layout,
    query,
  );
}

/** Match the effective authorized sidebar, including tenant customization and single-module menus. */
export function useCurrentScreenInSidebar() {
  const pathname = useRouterState({ select: (s) => s.location.pathname.replace(/\/$/, "") });
  const user = useSession((s) => s.user);
  const entitlements = useTenantEntitlements();
  const modules = tenantModules(
    entitlements.data?.features,
    Boolean(entitlements.data) && !entitlements.isError,
  );
  const portal = user?.roleKey === "customer_portal";
  const groups = useConfiguredAdminGroups(
    portal ? [] : filterAdminGroupsByPermissions(adminGroups, user?.permissions, modules),
    user?.permissions,
    modules,
    portal,
  );
  return groups.some((group) =>
    group.items.some((item) => item.to.replace(/\/$/, "") === pathname),
  );
}

export function useRegistrationBackLink() {
  const location = useRouterState({
    select: (s) => ({ pathname: s.location.pathname, state: s.location.state }),
  });
  const inSidebar = useCurrentScreenInSidebar();
  return showHubReturn(
    "registrations",
    location.pathname,
    pageNavigationOrigin(location.state),
    inSidebar,
  );
}
