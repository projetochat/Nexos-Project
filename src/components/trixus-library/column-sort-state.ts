export type ColumnSortState = { field: string; direction: "asc" | "desc" } | null;

export function columnSortAria(
  current: ColumnSortState,
  field?: string,
): "ascending" | "descending" | "none" {
  if (!field || !current || current.field !== field) return "none";
  return current.direction === "asc" ? "ascending" : "descending";
}

export function nextColumnSort(current: ColumnSortState, field: string): ColumnSortState {
  if (current?.field !== field) return { field, direction: "asc" };
  return current.direction === "asc" ? { field, direction: "desc" } : null;
}

/** Apply to the full loaded dataset before pagination; server-paged tables must sort through their API. */
export function sortTableRecords<T>(
  records: readonly T[],
  sort: ColumnSortState,
  value: (record: T, field: string) => string | number | null | undefined,
): T[] {
  if (!sort) return [...records];
  return records
    .map((record, index) => ({ record, index }))
    .sort((a, b) => {
      const av = value(a.record, sort.field),
        bv = value(b.record, sort.field);
      const result =
        typeof av === "number" && typeof bv === "number"
          ? av - bv
          : String(av ?? "").localeCompare(String(bv ?? ""), "pt-BR", {
              numeric: true,
              sensitivity: "base",
            });
      return (sort.direction === "desc" ? -result : result) || a.index - b.index;
    })
    .map(({ record }) => record);
}
