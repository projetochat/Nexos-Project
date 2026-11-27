import { redirect, type HistoryState } from "@tanstack/react-router";
import { SETTINGS_SECTIONS, type SettingsSection } from "./settings-route-context";
type TabState = HistoryState & { trixusSettingsTab?: { path: string; tab: string } };
/** Tab selection is UI history state, never an access grant. Scoped to its section path. */
export function settingsTabState(path: string, tab: string) {
  return (previous: HistoryState): TabState => ({ ...previous, trixusSettingsTab: { path, tab } });
}
export function selectedSettingsTab(location: {
  pathname: string;
  search: unknown;
  state: unknown;
}) {
  const query = location.search as { tab?: unknown };
  if (typeof query?.tab === "string")
    return location.pathname === "/configuracoes/chat" && query.tab === "queues"
      ? "chat-filters"
      : query.tab;
  const stored = (location.state as TabState | undefined)?.trixusSettingsTab;
  return stored?.path === location.pathname
    ? location.pathname === "/configuracoes/chat" && stored.tab === "queues"
      ? "chat-filters"
      : stored.tab
    : undefined;
}
/** Compatibility for saved URLs: consume tab once, retaining the selected panel in history. */
export function cleanSettingsTabUrl(
  section: SettingsSection,
  location: { pathname: string; search: unknown; state: HistoryState },
) {
  const query = location.search as Record<string, unknown>;
  if (typeof query?.tab !== "string") return;
  const { tab, ...rest } = query;
  const path = SETTINGS_SECTIONS[section].path;
  throw redirect({
    to: path,
    search: rest as never,
    state: settingsTabState(path, tab),
    replace: true,
  });
}
