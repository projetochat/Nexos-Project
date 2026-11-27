import { expect, it } from "vitest";
import { brazilDocumentDisplay } from "./input-masks";
it("shows CPF or CNPJ masks without changing the stored document", () => {
  expect(brazilDocumentDisplay("12345678901")).toEqual({ label: "CPF", value: "123.456.789-01" });
  expect(brazilDocumentDisplay("30971996000143")).toEqual({
    label: "CNPJ",
    value: "30.971.996/0001-43",
  });
  expect(brazilDocumentDisplay("30.971.996/0001-43").value).toBe("30.971.996/0001-43");
  expect(brazilDocumentDisplay(null)).toEqual({ label: "CPF / CNPJ", value: "" });
  expect(brazilDocumentDisplay("123")).toEqual({ label: "CPF / CNPJ", value: "123" });
});
