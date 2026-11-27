import { describe, it, expect } from "vitest";

import {
  columnSortAria,
  nextColumnSort,
  sortTableRecords,
} from "@/components/trixus-library/column-sort-state";
describe("ordenação compartilhada", () => {
  it("alterna crescente, decrescente e ordem original", () => {
    const a = nextColumnSort(null, "name");
    expect(a?.direction).toBe("asc");
    const b = nextColumnSort(a, "name");
    expect(b?.direction).toBe("desc");
    expect(nextColumnSort(b, "name")).toBeNull();
  });
  it("ordena números e preserva empates sem alterar a origem", () => {
    const rows = [
      { v: 10, id: 1 },
      { v: 2, id: 2 },
      { v: 2, id: 3 },
    ];
    expect(
      sortTableRecords(rows, { field: "v", direction: "asc" }, (r) => r.v).map((r) => r.id),
    ).toEqual([2, 3, 1]);
    expect(rows.map((r) => r.id)).toEqual([1, 2, 3]);
    expect(sortTableRecords(rows, null, (r) => r.v)).toEqual(rows);
  });
});

it("does not mark actions or unmapped headers as sorted when no column is selected", () => {
  expect(columnSortAria(null, undefined)).toBe("none");
  expect(columnSortAria({ field: "name", direction: "asc" }, undefined)).toBe("none");
  expect(columnSortAria({ field: "name", direction: "desc" }, "name")).toBe("descending");
});
