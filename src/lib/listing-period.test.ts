import { describe, expect, it } from "vitest";
import {
  LISTING_PERIOD_OPTIONS,
  datesForListingPeriod,
  withinListingDates,
} from "./listing-period";
describe("listing periods", () => {
  it("places Selecione before Hoje and clears both dates", () => {
    expect(LISTING_PERIOD_OPTIONS.slice(0, 2).map((x) => x.label)).toEqual(["Selecione", "Hoje"]);
    expect(datesForListingPeriod("all")).toEqual({ start: "", end: "" });
  });
  it("does not restrict empty boundaries and preserves filled ones", () => {
    expect(withinListingDates("2020-01-01", { start: "", end: "" })).toBe(true);
    expect(withinListingDates("2030-01-01", { start: "", end: "" })).toBe(true);
    expect(withinListingDates("2020-01-01", { start: "2021-01-01", end: "" })).toBe(false);
    expect(withinListingDates("2030-01-01", { start: "", end: "2021-01-01" })).toBe(false);
  });
});
