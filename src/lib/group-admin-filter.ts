export type GroupAdminFilter = "all" | "yes" | "no";
/** Unknown cached metadata must never be presented as a confirmed non-admin. */
export function matchesGroupAdmin(value: boolean | undefined, filter: GroupAdminFilter) {
  return filter === "all" || value === (filter === "yes");
}
