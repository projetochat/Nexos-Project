import { defaultSidebarPermissionOrder } from "./default-sidebar-order";
export const ACCESS_MODULES = [
  { id: "geral", label: "Geral" },
  { id: "chat", label: "Chat" },
  { id: "chamados", label: "Chamados" },
  { id: "assinaturas", label: "Assinaturas" },
  { id: "central", label: "Central" },
  { id: "telemetria", label: "Telemetria" },
] as const;
export type AccessModule = (typeof ACCESS_MODULES)[number]["id"];
function permissionModule(id: string, fallback: string): AccessModule {
  if (id === "central.access" || id.startsWith("platform.")) return "central";
  if (id.startsWith("ai_agents.")) return "geral";
  if (id.startsWith("tickets.")) return "chamados";
  if (id.startsWith("subscriptions.")) return "assinaturas";
  if (id.startsWith("telemetry.")) return "telemetria";
  if (
    ["contacts.", "users.", "roles.", "departments."].some((prefix) => id.startsWith(prefix)) ||
    ["settings.manage", "menu.configure"].includes(id)
  )
    return "geral";
  if (
    [
      "dashboard.",
      "conversations.",
      "messages.",
      "leads.",
      "history.",
      "connections.",
      "groups.",
      "chat.",
      "kanban.",
      "schedules.",
      "bot_flows.",
      "automations.",
      "campaigns.",
      "ai_agents.",
    ].some((prefix) => id.startsWith(prefix))
  )
    return "chat";
  return fallback === "chat" || fallback === "chamados" || fallback === "assinaturas"
    ? fallback
    : "geral";
}
function isDashboardGroup(group: { items: { id: string }[] }) {
  return group.items.some(({ id }) => id.startsWith("dashboard.") || id.includes(".dashboard."));
}
/** Presentation only: callers pass the catalog already filtered for this tenant/profile. */
export function permissionModuleTabs<
  T extends { title: string; tab: string; items: { id: string }[] },
>(groups: T[]) {
  return ACCESS_MODULES.map((module) => ({
    ...module,
    groups: groups.flatMap((group) => {
      const items = group.items.filter(
        (item) => permissionModule(item.id, group.tab) === module.id,
      );
      return items.length ? [{ ...group, items }] : [];
    }),
  }))
    .filter((module) => module.groups.length)
    .map((module) => ({
      ...module,
      groups: [...module.groups].sort(
        (a, b) => defaultSidebarPermissionOrder(a) - defaultSidebarPermissionOrder(b),
      ),
    }));
}

/** Combines shared (Geral) and Chat permissions into sidebar order for Chat-only tenants. */
export function unifiedGeneralChatPermissionGroups<
  T extends { title: string; tab: string; items: { id: string }[] },
>(groups: T[]) {
  const displayTitle: Record<string, string> = {
    "Dashboard · Chat": "Dashboards",
    "Campanhas do Chat": "Campanhas",
    "Usuários/Atendentes": "Atendentes",
    "Perfil de Acesso": "Perfis de Acesso",
    Automações: "Fluxo de Bot",
  };
  const accessGroups = permissionModuleTabs(groups)
    .filter((module) => module.id === "geral" || module.id === "chat")
    .flatMap((module) => module.groups);
  const byTitle = new Map<string, T>();
  for (const sourceGroup of accessGroups) {
    const group = {
      ...sourceGroup,
      title: displayTitle[sourceGroup.title] ?? sourceGroup.title,
    };
    const previous = byTitle.get(group.title);
    if (!previous) {
      byTitle.set(group.title, { ...group, items: [...group.items] });
      continue;
    }
    const ids = new Set(previous.items.map((item) => item.id));
    byTitle.set(group.title, {
      ...previous,
      items: [...previous.items, ...group.items.filter((item) => !ids.has(item.id))],
    });
  }
  return [...byTitle.values()]
    .map((group, index) => ({
      group,
      index,
      rank: Math.min(
        ...group.items.map((item) => defaultSidebarPermissionOrder({ items: [item] })),
      ),
    }))
    .sort((left, right) => left.rank - right.rank || left.index - right.index)
    .map(({ group }) => group);
}
