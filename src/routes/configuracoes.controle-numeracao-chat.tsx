import { redirect as settingsRedirect } from "@tanstack/react-router";
import { settingsDestination } from "@/lib/settings-route-context";
import { createFileRoute } from "@tanstack/react-router";
import { ModuleSettingsTabs } from "@/components/module-settings-tabs";
export const Route = createFileRoute("/configuracoes/controle-numeracao-chat")({
  beforeLoad: () => {
    throw settingsRedirect({ ...settingsDestination("chat", "chat-numbering"), replace: true });
  },
  component: () => <ModuleSettingsTabs module="chat" active="chat-numbering" />,
});
