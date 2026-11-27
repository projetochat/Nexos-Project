import { it, expect } from "vitest";
import { recordCountLabel } from "./record-count-label";
it.each([
  [0, "0 registros."],
  [1, "1 registro."],
  [2, "2 registros."],
  [1000, "1.000 registros."],
])("formats screen count %s", (value, expected) =>
  expect(recordCountLabel(value as number)).toBe(expected),
);
