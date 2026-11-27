import { settingsContextUnavailable } from "@/lib/settings-catalog";
import { createFileRoute, Outlet, useRouterState } from "@tanstack/react-router";
import { AppShell, PageContainer } from "@/components/app-shell";
import { SettingsBackLink } from "@/components/settings-hub";
import { useTenantEntitlements, tenantModules } from "@/hooks/use-tenant-entitlements";
export const Route = createFileRoute("/configuracoes")({ component: ConfiguracoesLayout });
function ConfiguracoesLayout() {
  const location = useRouterState({ select: (state) => state.location });
  const entitlements = useTenantEntitlements();
  const modules = tenantModules(
    entitlements.data?.features,
    Boolean(entitlements.data) && !entitlements.isError,
  );
  const path = location.pathname.replace(/\/$/, "");
  const search = location.search as { module?: string };
  const unavailable = settingsContextUnavailable(path, search, modules);
  return (
    <AppShell>
      <PageContainer className="overflow-x-hidden">
        {path !== "/configuracoes" && <SettingsBackLink />}
        {unavailable ? (
          <p role="status">Este módulo não está liberado para a sua empresa.</p>
        ) : (
          <Outlet />
        )}
      </PageContainer>
    </AppShell>
  );
}
