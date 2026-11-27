import { cleanSettingsTabUrl } from "@/lib/settings-tab-navigation";
import { createFileRoute } from "@tanstack/react-router";
import { ModuleSettingsTabs } from "@/components/module-settings-tabs";
export const Route = createFileRoute("/configuracoes/assinaturas")({
  beforeLoad: ({ location }) => cleanSettingsTabUrl("subscriptions", location),
  validateSearch: (s: Record<string, unknown>): { tab?: string } => ({
    tab: typeof s.tab === "string" ? s.tab : undefined,
  }),
  component: () => <ModuleSettingsTabs module="subscriptions" active="platform" />,
});
