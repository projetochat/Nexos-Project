import { describe, expect, it, vi } from "vitest";
import { loadAllIntegrationPages } from "./resource-pagination";

describe("loadAllIntegrationPages", () => {
  it("requests integration pages at the API maximum and collects every record", async () => {
    const signal = new AbortController().signal;
    const fetchPage = vi.fn(async (page: number, pageSize: number) => {
      const all = Array.from({ length: 101 }, (_, index) => ({ id: `i-${index + 1}` }));
      const start = (page - 1) * pageSize;
      return {
        items: all.slice(start, start + pageSize),
        total: all.length,
        page,
        pageSize,
      };
    });

    const result = await loadAllIntegrationPages(fetchPage, signal);

    expect(fetchPage.mock.calls.map(([page, pageSize]) => [page, pageSize])).toEqual([
      [1, 50],
      [2, 50],
      [3, 50],
    ]);
    expect(result.items).toHaveLength(101);
    expect(result.items[0].id).toBe("i-1");
    expect(result.items.at(-1)?.id).toBe("i-101");
  });
});
