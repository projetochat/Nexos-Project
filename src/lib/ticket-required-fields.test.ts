// @vitest-environment jsdom
import { expect, it } from "vitest";
import { ticketDescriptionHasContent, ticketRequiredFields } from "./ticket-required-fields";
const base = {
  title: "",
  description: "<p><br></p>",
  customerId: "",
  requireCustomer: true,
  departmentId: "",
  departmentProvidedByPortal: false,
  customerDepartmentId: "",
  requireCustomerDepartment: false,
  originBranchId: "",
  requireOriginBranch: false,
};
it("reports all applicable fields at once without requiring optional requester/attachments", () => {
  expect(ticketRequiredFields(base).map((item) => item.label)).toEqual([
    "Cliente",
    "Departamento responsável",
    "Título",
    "Descrição",
  ]);
  expect(
    ticketRequiredFields({
      ...base,
      customerId: "customer",
      requireCustomerDepartment: true,
      requireOriginBranch: true,
    }).map((item) => item.label),
  ).toEqual([
    "Departamento responsável",
    "Departamento do cliente",
    "Filial de origem",
    "Título",
    "Descrição",
  ]);
});
it("preserves portal-department resolution and edits without introducing customer requirements", () => {
  expect(
    ticketRequiredFields({
      ...base,
      title: "Teste",
      description: "<p>Descrição</p>",
      requireCustomer: false,
      departmentProvidedByPortal: true,
      requireCustomerDepartment: true,
      customerDepartmentId: "portal-dept",
    }),
  ).toEqual([]);
});
it("rejects semantically empty markup but accepts text and embedded content", () => {
  expect(ticketDescriptionHasContent("<p>&nbsp;\u200b</p><div><br></div>")).toBe(false);
  expect(ticketDescriptionHasContent("<p>Texto</p>")).toBe(true);
  expect(ticketDescriptionHasContent('<p><img src="/attachment/1" /></p>')).toBe(true);
});
