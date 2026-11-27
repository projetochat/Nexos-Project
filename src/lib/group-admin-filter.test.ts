import { it, expect } from "vitest";
import { matchesGroupAdmin } from "./group-admin-filter";
it("separates confirmed administrator and nonadministrator records while keeping All inclusive", () => {
  const values = [true, false, undefined];
  expect(values.filter((x) => matchesGroupAdmin(x, "all"))).toEqual(values);
  expect(values.filter((x) => matchesGroupAdmin(x, "yes"))).toEqual([true]);
  expect(values.filter((x) => matchesGroupAdmin(x, "no"))).toEqual([false]);
});
