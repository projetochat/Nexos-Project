export type RecordStatusFilterValue = "all" | "active" | "inactive";

export function matchesRecordStatus(
  active: boolean | null | undefined,
  filter: RecordStatusFilterValue,
) {
  return filter === "all" || (active !== false) === (filter === "active");
}
