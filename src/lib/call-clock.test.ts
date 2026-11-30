import { expect, it } from "vitest";
import { formatCallElapsed } from "./call-clock";
it("formats elapsed call time across minute and hour boundaries", () => {
  expect(formatCallElapsed(0)).toBe("00:00:00");
  expect(formatCallElapsed(284)).toBe("00:04:44");
  expect(formatCallElapsed(3601)).toBe("01:00:01");
  expect(formatCallElapsed(-1)).toBe("00:00:00");
  expect(formatCallElapsed(Number.NaN)).toBe("00:00:00");
});
