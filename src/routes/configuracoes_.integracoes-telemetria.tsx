import { redirect as settingsRedirect } from "@tanstack/react-router";
import { settingsDestination } from "@/lib/settings-route-context";
import { createFileRoute } from "@tanstack/react-router";
import { ModuleSettingsTabs } from "@/components/module-settings-tabs";
export const Route = createFileRoute("/configuracoes_/integracoes-telemetria")({
  beforeLoad: () => {
    throw settingsRedirect({
      ...settingsDestination("telemetry", "telemetry-integrations"),
      replace: true,
    });
  },
  component: () => (
    <ModuleSettingsTabs module="telemetry" active="telemetry-integrations" standalone />
  ),
});
