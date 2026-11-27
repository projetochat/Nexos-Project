import { describe, expect, it } from "vitest";
import { formatWaitingDuration } from "./waiting-duration";
describe("formatWaitingDuration", () => {
  it.each([
    [0, "0 min"],
    [1, "1 min"],
    [26, "26 min"],
    [59, "59 min"],
    [60, "1h"],
    [61, "1h e 1 min"],
    [236, "3h e 56 min"],
    [506, "8h e 26 min"],
    [1440, "1 dia"],
    [1946, "1 dia, 8h e 26 min"],
    [3386, "2 dias, 8h e 26 min"],
    [2880, "2 dias"],
  ])("formats %s minutes", (minutes, expected) => {
    expect(formatWaitingDuration(minutes as number)).toBe(expected);
  });
});
