import { expect, it } from "vitest";
import { isZeroIndicatorValue } from "./indicator-value";
it.each([0, -0, "0", "0,00", "R$ 0,00", "0%"])("recognizes zero indicator %s", (value) =>
  expect(isZeroIndicatorValue(value)).toBe(true),
);
it.each([1, "10", "0,10", "R$ 1,00", "", "Sem dados", null, undefined])(
  "preserves nonzero or absent value %s",
  (value) => expect(isZeroIndicatorValue(value)).toBe(false),
);
