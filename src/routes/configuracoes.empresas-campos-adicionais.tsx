import { redirect as settingsRedirect } from "@tanstack/react-router";
import { settingsDestination } from "@/lib/settings-route-context";
import { createFileRoute } from "@tanstack/react-router";
import { CompanySettingsTabs } from "@/components/company-settings-tabs";
export const Route = createFileRoute("/configuracoes/empresas-campos-adicionais")({
  beforeLoad: () => {
    throw settingsRedirect({
      ...settingsDestination("general", "campos-adicionais"),
      replace: true,
    });
  },
  component: () => <CompanySettingsTabs tab="campos-adicionais" />,
});
