import { createFileRoute } from "@tanstack/react-router";
import { AiAgentsPage } from "./agente-ia";
import { AppShell, PageContainer } from "@/components/app-shell";
import { tenantModules, useTenantEntitlements } from "@/hooks/use-tenant-entitlements";
export const Route = createFileRoute("/chamados_/agente-ia")({ component: TicketAiAgentsPage });
export function TicketAiAgentsPage() {
  const entitlement = useTenantEntitlements();
  const modules = tenantModules(
    entitlement.data?.features,
    !!entitlement.data && !entitlement.isError,
  );
  if (entitlement.isPending)
    return (
      <AppShell>
        <PageContainer>
          <p role="status">Carregando módulo...</p>
        </PageContainer>
      </AppShell>
    );
  if (!modules.tickets)
    return (
      <AppShell>
        <PageContainer>
          <p role="status">O módulo Chamados não está disponível.</p>
        </PageContainer>
      </AppShell>
    );
  return <AiAgentsPage />;
}
