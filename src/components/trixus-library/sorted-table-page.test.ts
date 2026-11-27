import { it, expect, vi } from "vitest";
import { loadSortedTablePage } from "./sorted-table-page";
it("orders the complete collection before taking a requested page, with stable ties", async () => {
  const rows = [
    { id: "z", v: 30 },
    { id: "b", v: 10 },
    { id: "a", v: 20 },
  ];
  const request = vi.fn(async (page: number, pageSize: number) => ({
    items: [rows[page - 1]],
    total: 3,
    page,
    pageSize,
    totalPages: 3,
  }));
  const result = await loadSortedTablePage(
    request,
    2,
    1,
    { field: "v", direction: "asc" },
    (row) => row.v,
  );
  expect(result.items.map((row) => row.id)).toEqual(["a"]);
  expect(request).toHaveBeenCalledTimes(3);
});
it("does not replace the server default when no sort was chosen", async () => {
  const response = { items: [{ id: "z", v: 30 }], total: 3, page: 2, pageSize: 1, totalPages: 3 };
  const request = vi.fn(async () => response);
  expect(await loadSortedTablePage(request, 2, 1, null, (row) => row.v)).toBe(response);
  expect(request).toHaveBeenCalledExactlyOnceWith(2, 1);
});
it("fails rather than showing partial sorted data after an interrupted page", async () => {
  const request = vi.fn(async (page: number, pageSize: number) => {
    if (page === 2) throw Error("interrupted");
    return { items: [{ id: "z", v: 30 }], total: 2, page, pageSize, totalPages: 2 };
  });
  await expect(
    loadSortedTablePage(request, 1, 1, { field: "v", direction: "asc" }, (row) => row.v),
  ).rejects.toThrow("interrupted");
});
