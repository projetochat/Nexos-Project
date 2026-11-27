import { expect, it } from "vitest";
import { matchesSearch, normalizeSearchText } from "./search-text";
it("finds accent and punctuation variants without changing input", () => {
  const q = "flavio";
  expect(matchesSearch("FLÁVIO - CORPORATIVO", q)).toBe(true);
  expect(q).toBe("flavio");
  expect(matchesSearch("(62) 99999-1234", "62999991234")).toBe(true);
  expect(normalizeSearchText("%_*")).toBe("");
});
