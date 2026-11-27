import { redirect as settingsRedirect } from "@tanstack/react-router";
import { settingsDestination } from "@/lib/settings-route-context";
import { createFileRoute } from "@tanstack/react-router";
import { ModuleSettingsTabs } from "@/components/module-settings-tabs";
export const Route = createFileRoute("/configuracoes_/eventos-telemetria")({
  beforeLoad: () => {
    throw settingsRedirect({
      ...settingsDestination("telemetry", "telemetry-events"),
      replace: true,
    });
  },
  component: () => <ModuleSettingsTabs module="telemetry" active="telemetry-events" standalone />,
});
