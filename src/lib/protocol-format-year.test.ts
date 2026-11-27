import { expect, it } from "vitest";
import { protocolFormatUsesYear } from "./protocol-format-year";
it("shows year digits only for formats and custom tokens that use year", () => {
  for (const format of ["YEAR_SEQUENCE", "YEAR_MONTH_SEQUENCE", "DATE_SEQUENCE"])
    expect(protocolFormatUsesYear(format)).toBe(true);
  expect(protocolFormatUsesYear("SEQUENCE")).toBe(false);
  for (const pattern of [null, "", "CH.{YEAR}.{SEQ}", "{DATE}.{SEQ}"])
    expect(protocolFormatUsesYear("CUSTOM", pattern)).toBe(true);
  for (const pattern of ["CH.{SEQ}", "{MONTH}.{SEQ}"])
    expect(protocolFormatUsesYear("CUSTOM", pattern)).toBe(false);
});
