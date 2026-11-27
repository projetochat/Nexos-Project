import { loadPlatformPages } from "@/lib/load-platform-pages";

import {
  sortTableRecords,
  type ColumnSortState,
} from "@/components/trixus-library/column-sort-state";
type Page<T> = { items: T[]; total: number; page: number; pageSize: number; totalPages: number };
/** Preserve server defaults until a column is chosen; never sort only one server page. */
export async function loadSortedTablePage<T extends { id: string }>(
  request: (page: number, pageSize: number) => Promise<Page<T>>,
  page: number,
  pageSize: number,
  sort: ColumnSortState,
  value: (row: T, field: string) => string | number | null | undefined,
): Promise<Page<T>> {
  if (!sort) return request(page, pageSize);
  const all = await loadPlatformPages((params) => request(params.page, params.pageSize));
  const ordered = sortTableRecords(all, sort, value);
  const totalPages = Math.max(1, Math.ceil(all.length / pageSize));
  const safePage = Math.min(page, totalPages);
  return {
    items: ordered.slice((safePage - 1) * pageSize, safePage * pageSize),
    total: all.length,
    page: safePage,
    pageSize,
    totalPages,
  };
}
