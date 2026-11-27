import { redirect as settingsRedirect } from "@tanstack/react-router";
import { settingsDestination } from "@/lib/settings-route-context";
import { createFileRoute } from "@tanstack/react-router";
import { CompanySettingsTabs } from "@/components/company-settings-tabs";
export const Route = createFileRoute("/configuracoes/empresas-padrao-cadastros")({
  beforeLoad: () => {
    throw settingsRedirect({
      ...settingsDestination("general", "padrao-cadastros"),
      replace: true,
    });
  },
  component: () => <CompanySettingsTabs tab="padrao-cadastros" />,
});
