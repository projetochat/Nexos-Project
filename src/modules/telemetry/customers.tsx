import { AppShell, PageContainer } from "@/components/app-shell";
import { Card } from "@/components/trixus-library";
import { ClientesPage as SharedCustomers } from "@/modules/directory/customers";
import { useTelemetryAccess } from "./access";

/** The shared customer registry, with its existing forms, API and tenant permissions. */
export function TelemetryCustomers({ selectedCustomerId }: { selectedCustomerId?: string }) {
  const access = useTelemetryAccess();
  const canReadCustomers = access.user?.permissions?.includes("contacts.read") === true;
  if (access.pending || !access.allowed || !canReadCustomers) {
    return (
      <AppShell>
        <PageContainer>
          <Card>
            {access.pending
              ? "Carregando..."
              : "Seu perfil não possui acesso ao cadastro de Clientes na Telemetria."}
          </Card>
        </PageContainer>
      </AppShell>
    );
  }
  return <SharedCustomers selectedCustomerId={selectedCustomerId} />;
}
