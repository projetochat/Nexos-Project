import type { HistoryState } from "@tanstack/react-router";
export type PageNavigationOrigin = "sidebar" | "registrations" | "settings";
export type PageNavigationState = HistoryState & { trixusNavigationOrigin?: PageNavigationOrigin };
/** Per-history-entry UI context only. This never grants access or changes a URL. */
export const navigationOriginState =
  (origin: PageNavigationOrigin) =>
  (previous: HistoryState): PageNavigationState => ({
    ...previous,
    trixusNavigationOrigin: origin,
  });
export function pageNavigationOrigin(state: unknown): PageNavigationOrigin | undefined {
  const value = (state as PageNavigationState | null)?.trixusNavigationOrigin;
  return value === "sidebar" || value === "registrations" || value === "settings"
    ? value
    : undefined;
}
export function showHubReturn(
  hub: "registrations" | "settings",
  pathname: string,
  origin: PageNavigationOrigin | undefined,
  inSidebar: boolean,
): boolean {
  if (origin === "sidebar") return false;
  if (origin === hub) return true;
  // Direct/legacy URLs without an origin retain the previous fallback behavior.
  return (
    pathname.startsWith(hub === "registrations" ? "/cadastros/" : "/configuracoes/") && !inSidebar
  );
}
