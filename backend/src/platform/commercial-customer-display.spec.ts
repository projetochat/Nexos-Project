import { describe, expect, it } from "vitest";
import {
  commercialCustomerSelection,
  commercialCustomerView,
  type CommercialClientSource,
} from "./commercial-customer";
describe("canonical commercial customer display", () => {
  it("projects canonical document/phone while preserving protected commercial responsible", () => {
    const profile = {
      id: "commercial",
      customerId: "canonical",
      customerTenantId: "root",
      responsibleName: "Responsável protegido",
      responsibleEmail: "protected@example.test",
      customer: {
        id: "canonical",
        name: "Cliente",
        document: "documento",
        phone: "+5562999999999",
        responsibleContactName: "Não sobrescrever",
        email: "other@example.test",
        city: null,
        state: null,
        country: null,
      },
    } as unknown as CommercialClientSource;
    const result = commercialCustomerView(profile);
    expect(commercialCustomerSelection.phone).toBe(true);
    expect(result.phone).toBe("+5562999999999");
    expect(result.document).toBe("documento");
    expect(result.responsibleName).toBe("Responsável protegido");
    expect(result.responsibleEmail).toBe("protected@example.test");
    expect(result.rootCustomerLink).toEqual({ customerId: "canonical", tenantId: "root" });
  });
});
