/** Only imports module code; never executes router beforeLoad/loader callbacks or mounts forms. */
export function authorizedWorkspaceCode(
  permissions: readonly string[],
  modules: { chat?: boolean; tickets?: boolean; telemetry?: boolean; subscriptions?: boolean },
): Record<string, boolean> {
  const any = (prefixes: string[]) =>
    permissions.some((p) => prefixes.some((prefix) => p.startsWith(prefix)));
  return {
    chat:
      !!modules.chat &&
      any(["conversations.", "history.", "chat.", "groups.", "connections.", "messages."]),
    directory:
      any(["contacts.", "departments.", "chat.tags."]) || permissions.includes("settings.manage"),
    control: permissions.includes("central.access"),
    tickets: !!modules.tickets && any(["tickets."]),
    telemetry: !!modules.telemetry && any(["telemetry."]),
    subscriptions: !!modules.subscriptions && any(["subscriptions."]),
    campaigns: !!modules.chat && any(["campaigns."]),
  };
}
