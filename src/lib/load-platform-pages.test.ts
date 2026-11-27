import { expect, it, vi } from "vitest";
import { loadPlatformPages } from "./load-platform-pages";
const rows = Array.from({ length: 205 }, (_, i) => ({ id: `record-${i}` }));
it("loads all real pages beyond one hundred records", async () => {
  const request = vi.fn(async ({ page, pageSize }) => ({
    items: rows.slice((page - 1) * pageSize, page * pageSize),
    page,
    pageSize,
    total: rows.length,
    totalPages: 3,
  }));
  expect(await loadPlatformPages(request)).toEqual(rows);
  expect(request).toHaveBeenCalledTimes(3);
});
it("does not return duplicated or partially missing records", async () => {
  const request = vi.fn(async ({ page, pageSize }) => ({
    items: page === 1 ? rows.slice(0, 100) : rows.slice(0, 100),
    page,
    pageSize,
    total: 200,
    totalPages: 2,
  }));
  await expect(loadPlatformPages(request)).rejects.toThrow("repetiu");
});
it("rejects a repeated page number rather than looping", async () => {
  await expect(
    loadPlatformPages(async ({ pageSize }) => ({
      items: rows.slice(0, 100),
      page: 1,
      pageSize,
      total: 200,
      totalPages: 2,
    })),
  ).rejects.toThrow("inválida");
});
it("propagates subsequent page failure without returning the first page", async () => {
  await expect(
    loadPlatformPages(async ({ page, pageSize }) => {
      if (page === 2) throw new Error("indisponível");
      return { items: rows.slice(0, 100), page, pageSize, total: 200, totalPages: 2 };
    }),
  ).rejects.toThrow("indisponível");
});
it("rejects a changing snapshot or incomplete last page", async () => {
  await expect(
    loadPlatformPages(async ({ page, pageSize }) => ({
      items: rows.slice((page - 1) * 100, page * 100),
      page,
      pageSize,
      total: page === 1 ? 200 : 201,
      totalPages: 2,
    })),
  ).rejects.toThrow("mudaram");
  await expect(
    loadPlatformPages(async ({ page, pageSize }) => ({
      items: rows.slice(0, 99),
      page,
      pageSize,
      total: 100,
      totalPages: 1,
    })),
  ).rejects.toThrow("incompleta");
});
it("accepts an empty complete result", async () => {
  expect(
    await loadPlatformPages(async ({ page, pageSize }) => ({
      items: [],
      page,
      pageSize,
      total: 0,
      totalPages: 1,
    })),
  ).toEqual([]);
});
