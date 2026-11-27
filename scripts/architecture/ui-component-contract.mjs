/** Stable component exports. Route definitions, providers and identity remain in the host. */
export const uiComponentContract = Object.freeze({
  telemetry: { page: ["TelemetryPage"] },
  chat: {
    inbox: ["InboxIndex", "InboxLayout", "NewConversationModal"],
    conversation: ["ConversationPage", "MessageBubble", "ContactPanel"],
    history: ["HistoricoPage"],
    queues: ["Page"],
    groups: ["GroupsPage", "CreateGroupModal", "GroupDetailModal"],
    "quick-replies": ["QuickRepliesPage", "QuickReplyEditor"],
    connections: ["Page", "GreetingMessageEditor", "ServiceHoursTable"],
  },
  tickets: {
    page: ["ChamadosPage", "TicketEditor"],
    "portal-dashboard": ["CustomerPortalDashboardPage"],
  },
  subscriptions: { page: ["SubscriptionsPage"] },
  directory: {
    contacts: ["ContatosPage", "ContactFormModal", "CountryCodeSelect"],
    customers: ["ClientesPage"],
    tags: ["Page", "TagSoundStatus", "EtiquetaForm"],
    departments: ["Page", "DepartamentoForm", "DepartmentInstanceMultiSelect"],
  },
  campaigns: { page: ["Page"] },
  control: { page: ["ControlPage", "PolicyForm"] },
});
export function uiComponentAlias(domain, source, name) {
  if (!uiComponentContract[domain]?.[source]?.includes(name))
    throw Error("UNDECLARED_UI_COMPONENT_EXPORT");
  return "ui_" + [domain, source, name].map((part) => part.replaceAll("-", "_")).join("_");
}
