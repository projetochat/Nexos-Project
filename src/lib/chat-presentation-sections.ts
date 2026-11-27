import { CHAT_FILTER_DEFAULTS, type ChatFilters } from "./chat-filter-configuration";
export type ChatPresentationSection = "filters" | "cards";
export function presentationSectionPatch(
  configuration: ChatFilters,
  section: ChatPresentationSection,
): Partial<ChatFilters> {
  if (section === "cards")
    return {
      cardFields: { customer: true, department: true, profile: true, ...configuration.cardFields },
    };
  return {
    ...Object.fromEntries(
      Object.keys(CHAT_FILTER_DEFAULTS).map((key) => [
        key,
        configuration[key as keyof typeof CHAT_FILTER_DEFAULTS],
      ]),
    ),
    contactFields: [...(configuration.contactFields ?? [])],
  };
}
/** Other sections always come from the persisted baseline, never another unsaved draft. */
export function presentationSectionPayload(
  baseline: ChatFilters,
  draft: ChatFilters,
  section: ChatPresentationSection,
): ChatFilters {
  return { ...baseline, ...presentationSectionPatch(draft, section) };
}
