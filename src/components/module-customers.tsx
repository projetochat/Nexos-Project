import { ClientesPage } from "@/modules/directory/customers";
import { AppShell, PageContainer } from "@/components/app-shell";
import { useTenantEntitlements, tenantModules } from "@/hooks/use-tenant-entitlements";
import { usePresentedSession } from "@/lib/unified-session-runtime";
import { canAccessSessionRoute } from "@/lib/session";
export function ModuleCustomers({
  module,
  selectedCustomerId,
}: {
  module: "tickets" | "subscriptions";
  selectedCustomerId?: string;
}) {
  const user = usePresentedSession((state) => state.user);
  const entitlements = useTenantEntitlements();
  const modules = tenantModules(
    entitlements.data?.features,
    Boolean(entitlements.data) && !entitlements.isError,
  );
  const path = module === "tickets" ? "/chamados/clientes" : "/assinaturas/clientes";
  const allowed =
    Boolean(user) &&
    !entitlements.isPending &&
    !entitlements.isError &&
    canAccessSessionRoute(path, user?.roleKey, user?.permissions, modules);
  if (!allowed)
    return (
      <AppShell>
        <PageContainer>
          <p role="status">
            {entitlements.isPending
              ? "Carregando..."
              : "Seu perfil não possui acesso ao cadastro de Clientes neste módulo."}
          </p>
        </PageContainer>
      </AppShell>
    );
  return <ClientesPage selectedCustomerId={selectedCustomerId} ticketTabs={module === "tickets"} />;
}
