import { redirect as settingsRedirect } from "@tanstack/react-router";
import { settingsDestination } from "@/lib/settings-route-context";
import { createFileRoute } from "@tanstack/react-router";
import { ModuleSettingsTabs } from "@/components/module-settings-tabs";
export const Route = createFileRoute("/configuracoes_/auditoria")({
  beforeLoad: () => {
    throw settingsRedirect({ ...settingsDestination("subscriptions", "auditoria"), replace: true });
  },
  component: () => <ModuleSettingsTabs module="subscriptions" active="auditoria" standalone />,
});
