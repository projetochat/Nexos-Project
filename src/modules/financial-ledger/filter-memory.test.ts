// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import {
  defaultFinancialFilters,
  financialFilterKey,
  readFinancialFilters,
  writeFinancialFilters,
} from "./filter-memory";
beforeEach(() => {
  localStorage.clear();
  vi.useRealTimers();
});
it("restores filters after reopening and isolates users and tenants", () => {
  const key = financialFilterKey("user1", "tenant1");
  const filters = {
    ...defaultFinancialFilters(),
    q: "Documento 123",
    nature: "EXPENSE",
    status: "OPEN",
    category: "Aluguel",
    payment: "PIX",
    basis: "due",
    period: "custom" as const,
    dates: { start: "2026-10-01", end: "2026-10-31" },
  };
  writeFinancialFilters(key, filters);
  expect(readFinancialFilters(key)).toEqual(filters);
  expect(readFinancialFilters(financialFilterKey("user2", "tenant1")).q).toBe("");
  expect(readFinancialFilters(financialFilterKey("user1", "tenant2")).q).toBe("");
  expect(financialFilterKey(undefined, "tenant1")).toBeNull();
});
it("persists clearing filters and tolerates invalid storage", () => {
  const key = financialFilterKey("user1", "tenant1")!;
  localStorage.setItem(key, "broken");
  expect(readFinancialFilters(key)).toEqual(defaultFinancialFilters());
  writeFinancialFilters(key, { ...defaultFinancialFilters(), q: "old" });
  writeFinancialFilters(key, defaultFinancialFilters());
  expect(readFinancialFilters(key).q).toBe("");
});
it("recalculates relative dates when reopening on another day", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-16T12:00:00"));
  const key = financialFilterKey("user1", "tenant1");
  writeFinancialFilters(key, defaultFinancialFilters());
  vi.setSystemTime(new Date("2026-11-17T12:00:00"));
  expect(readFinancialFilters(key).dates.start).toBe("2026-11-17");
  vi.useRealTimers();
});
