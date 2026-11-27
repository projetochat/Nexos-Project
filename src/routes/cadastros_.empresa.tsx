import { ElementDictionary } from "@/components/element-dictionary";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { SettingsBackLink } from "@/components/settings-hub";
import { EmpresaSettings } from "./configuracoes.empresa";
import { PlatformSettingsContent } from "./admin.configuracoes";
import { AppShell, PageContainer } from "@/components/app-shell";
import { SectionHeader } from "@/components/trixus-library";
import { usePresentedSession } from "@/lib/unified-session-runtime";
import { canAccessCentralRoute, hasCentralAccess } from "@/lib/central-module";
export const Route = createFileRoute("/cadastros_/empresa")({
  validateSearch: (search: Record<string, unknown>): { tab?: "plataforma" | "elementos" } => ({
    tab: search.tab === "plataforma" || search.tab === "elementos" ? search.tab : undefined,
  }),
  beforeLoad: ({ search }) => {
    throw redirect({
      to:
        search.tab === "plataforma"
          ? "/configuracoes/plataforma"
          : search.tab === "elementos"
            ? "/configuracoes/dicionario-elementos"
            : "/configuracoes/empresa",
      replace: true,
    });
  },
  head: () => ({ meta: [{ title: "Trixus | App" }] }),
  component: CompanySettingsPage,
});
export function CompanySettingsPage() {
  return <CompanySettingsContent tab={Route.useSearch().tab} />;
}
export function CompanySettingsContent({ tab }: { tab?: "plataforma" | "elementos" } = {}) {
  const user = usePresentedSession((state) => state.user);
  const companyAllowed =
    user?.roleKey !== "customer_portal" && user?.permissions?.includes("settings.manage") === true;
  // O servidor concede central.access somente na tenant raiz registrada.
  const dictionaryAllowed = companyAllowed && hasCentralAccess(user?.permissions, user?.roleKey);
  const platformAllowed = canAccessCentralRoute(
    "/assinaturas/configuracoes",
    user?.permissions,
    user?.roleKey,
  );
  const active =
    tab === "elementos"
      ? dictionaryAllowed
        ? "elementos"
        : null
      : tab === "plataforma"
        ? platformAllowed
          ? "plataforma"
          : null
        : companyAllowed
          ? "empresa"
          : platformAllowed
            ? "plataforma"
            : null;
  return (
    <AppShell>
      <PageContainer>
        <SettingsBackLink />
        <SectionHeader
          title={
            active === "elementos"
              ? "Dicionário de Elementos"
              : active === "plataforma"
                ? "Configuração da Plataforma"
                : "Empresa"
          }
        />
        {active ? (
          <section
            aria-label={
              active === "elementos"
                ? "Dicionário de Elementos"
                : active === "plataforma"
                  ? "Configuração da Plataforma"
                  : "Empresa"
            }
          >
            {active === "elementos" ? (
              <ElementDictionary />
            ) : active === "empresa" ? (
              <EmpresaSettings />
            ) : (
              <PlatformSettingsContent />
            )}
          </section>
        ) : (
          <p>Seu perfil não possui acesso a estas configurações.</p>
        )}
      </PageContainer>
    </AppShell>
  );
}
