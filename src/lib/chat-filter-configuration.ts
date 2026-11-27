import { apiRequest } from "./trixus-api";
export const CHAT_FILTER_DEFAULTS = {
  search: true,
  instances: false,
  customers: false,
  private: true,
  groups: true,
  unread: true,
} as const;
export const CHAT_FILTER_DEFAULT_CONTACT_FIELDS: readonly string[] = [];
export type ChatFilterId = keyof typeof CHAT_FILTER_DEFAULTS;
export type ChatFilters = Record<ChatFilterId, boolean> & {
  contactFields?: string[];
  printLogs?: boolean;
  printCorporateData?: boolean;
  cardFields?: { customer: boolean; department: boolean; profile: boolean };
};
export type ChatContactFilterField = {
  id: string;
  label: string;
  available: boolean;
  options: { value: string; label: string }[];
};
export const getChatContactFilterCatalog = (
  signal?: AbortSignal,
  context: "chat" | "contacts" = "chat",
) =>
  apiRequest<ChatContactFilterField[]>(
    context === "contacts"
      ? "/conversations/contact-list-filter-catalog"
      : "/conversations/contact-filter-catalog",
    { signal },
  );
export type ChatFilterSettings = {
  revision: number;
  configuration: ChatFilters;
  defaults: ChatFilters;
  instanceFilterPolicy?: { required: boolean; locked: boolean };
};
export const CHAT_FILTER_FIELDS: { id: ChatFilterId; label: string; description: string }[] = [
  { id: "instances", label: "Instância", description: "Selecionar as instâncias do atendimento." },
  { id: "customers", label: "Cliente", description: "Selecionar clientes na lista de conversas." },
];
export function getChatFilterSettings(signal?: AbortSignal, context: "chat" | "contacts" = "chat") {
  return apiRequest<ChatFilterSettings>(
    context === "contacts"
      ? "/conversations/contact-list-filter-configuration"
      : "/conversations/filter-configuration",
    { signal },
  );
}
export function saveChatFilterSettings(
  configuration: ChatFilters | null,
  expectedRevision: number,
) {
  return apiRequest<ChatFilterSettings>("/conversations/filter-configuration", {
    method: "PATCH",
    body: JSON.stringify({ configuration, expectedRevision }),
  });
}

/** Contacts use their own fixed defaults, never the editable Chat selection. */
export function contactListingFilters(settings?: ChatFilterSettings): ChatFilters {
  return {
    ...CHAT_FILTER_DEFAULTS,
    contactFields: ["tags"],
    instances: settings?.defaults.instances ?? false,
  };
}
