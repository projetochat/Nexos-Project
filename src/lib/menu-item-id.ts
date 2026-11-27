import { screenContextTarget } from "./screen-context-paths";
import type { RegistrationEntry } from "./registration-catalog";
export function menuItemId(entry: Pick<RegistrationEntry, "to" | "search">): string {
  const target = screenContextTarget(entry.to, entry.search);
  const query = Object.entries(target.search)
    .filter(([, value]) => value !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return (
    target.to +
    (query.length ? "?" + new URLSearchParams(query as [string, string][]).toString() : "")
  );
}
