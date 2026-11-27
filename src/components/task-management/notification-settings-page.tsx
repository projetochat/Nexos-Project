import { useQuery, useQueryClient } from "@tanstack/react-query";
import { usePresentedSession } from "@/lib/unified-session-runtime";
import { taskManagementApi } from "@/lib/task-management";
import { TaskSettingsPanel } from "./task-settings-panel";
import { TaskError } from "./task-ui";
export function NotificationSettingsPage() {
  const user = usePresentedSession((s) => s.user),
    qc = useQueryClient();
  const permissions = user?.permissions ?? [],
    allowed = permissions.includes("chat.configure");
  const scope = `${user?.empresaId}:${user?.id}:${user?.roleId}:${user?.roleKey}:${[...permissions].sort().join(",")}`;
  const base = [
    "trixus",
    "notification-settings",
    user?.empresaId,
    user?.id,
    [...permissions].sort().join(","),
  ];
  const settings = useQuery({
    queryKey: [...base, "settings"],
    queryFn: taskManagementApi.settings,
    enabled: allowed,
  });
  const smtp = useQuery({
    queryKey: [...base, "smtp"],
    queryFn: taskManagementApi.smtp,
    enabled: allowed,
  });
  const capabilities = useQuery({
    queryKey: [...base, "capabilities"],
    queryFn: taskManagementApi.capabilities,
    enabled: allowed,
  });
  if (!allowed)
    return <p role="status">Seu perfil não possui acesso às configurações de notificações.</p>;
  if (settings.error || smtp.error || capabilities.error)
    return <TaskError error={settings.error || smtp.error || capabilities.error} />;
  if (!settings.data || !smtp.data || !capabilities.data)
    return <p role="status">Carregando configurações de notificações...</p>;
  return (
    <TaskSettingsPanel
      key={scope}
      notificationLayout
      settings={settings.data}
      smtp={smtp.data}
      capabilities={capabilities.data}
      canUpdate={permissions.includes("chat.configure")}
      canSend={permissions.includes("chat.configure")}
      onChanged={() => {
        void qc.invalidateQueries({ queryKey: base });
        void qc.invalidateQueries({ queryKey: ["trixus", "task-management"] });
      }}
    />
  );
}
