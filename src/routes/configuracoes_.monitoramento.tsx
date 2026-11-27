import { redirect as settingsRedirect } from "@tanstack/react-router";
import { settingsDestination } from "@/lib/settings-route-context";
import { createFileRoute } from "@tanstack/react-router";
import { ModuleSettingsTabs } from "@/components/module-settings-tabs";
export const Route = createFileRoute("/configuracoes_/monitoramento")({
  beforeLoad: () => {
    throw settingsRedirect({
      ...settingsDestination("subscriptions", "monitoramento"),
      replace: true,
    });
  },
  component: () => <ModuleSettingsTabs module="subscriptions" active="monitoramento" standalone />,
});
