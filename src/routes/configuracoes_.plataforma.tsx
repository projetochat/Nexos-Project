import { redirect as settingsRedirect } from "@tanstack/react-router";
import { settingsDestination } from "@/lib/settings-route-context";
import { createFileRoute } from "@tanstack/react-router";
import { ModuleSettingsTabs } from "@/components/module-settings-tabs";
export const Route = createFileRoute("/configuracoes_/plataforma")({
  beforeLoad: () => {
    throw settingsRedirect({ ...settingsDestination("subscriptions", "platform"), replace: true });
  },
  component: () => <ModuleSettingsTabs module="subscriptions" active="platform" standalone />,
});
