import { describe, expect, it } from "vitest";
import {
  brazilMobilePhoneDigits,
  contactPhoneForStorage,
  formatBrazilPhoneWithDdi,
  formatPhoneVariable,
} from "./phone-display";
describe("Brazilian contact ninth mobile digit", () => {
  it.each([
    ["556284997198", "5562984997198", "+5562984997198"],
    ["(62) 8499-7198", "62984997198", "+5562984997198"],
    ["+556296171414", "5562996171414", "+5562996171414"],
  ])("normalizes legacy mobile %s without changing provider identity", (input, digits, stored) => {
    expect(brazilMobilePhoneDigits(input)).toBe(digits);
    expect(contactPhoneForStorage(input)).toBe(stored);
  });
  it("presents the ninth digit consistently", () => {
    expect(formatBrazilPhoneWithDdi("556284997198")).toBe("+55 62 98499-7198");
    expect(formatPhoneVariable("556284997198")).toBe("+55 62 98499-7198");
  });
  it.each(["+5562984997198", "+552133334444", "+4930123456", "120363123456789@g.us"])(
    "does not rewrite a complete mobile, landline, foreign number or group %s",
    (input) => {
      expect(contactPhoneForStorage(input)).toBe(input);
    },
  );
});
