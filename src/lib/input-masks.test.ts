import { expect, it } from "vitest";
import { formatPhoneVariable, maskBrazilPhone } from "./input-masks";
it("adds the ninth digit to complete read-only mobile presentation", () => {
  expect(maskBrazilPhone(formatPhoneVariable("556284997198"))).toBe("(62) 98499-7198");
});
it("does not insert a digit into a partially typed phone field", () => {
  expect(maskBrazilPhone("6298499719")).toBe("(62) 9849-9719");
  expect(maskBrazilPhone("62984997198")).toBe("(62) 98499-7198");
});
