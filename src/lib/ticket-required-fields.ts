/** A rich editor's empty paragraphs/line breaks do not satisfy a required description. */
export function ticketDescriptionHasContent(html: string): boolean {
  if (!html.trim()) return false;
  const fragment = document.createElement("div");
  fragment.innerHTML = html;
  return (
    Boolean(fragment.textContent?.replace(/[\s\u200b\ufeff]/g, "")) ||
    Boolean(fragment.querySelector("img[src],video[src],audio[src]"))
  );
}

type TicketRequiredInput = {
  title: string;
  description: string;
  customerId: string;
  requireCustomer: boolean;
  departmentId: string;
  departmentProvidedByPortal: boolean;
  customerDepartmentId: string;
  requireCustomerDepartment: boolean;
  originBranchId: string;
  requireOriginBranch: boolean;
};
export function ticketRequiredFields(input: TicketRequiredInput) {
  const missing: Array<{ key: string; label: string }> = [];
  if (input.requireCustomer && !input.customerId)
    missing.push({ key: "customerId", label: "Cliente" });
  if (!input.departmentId && !input.departmentProvidedByPortal)
    missing.push({ key: "departmentId", label: "Departamento responsável" });
  if (input.requireCustomerDepartment && !input.customerDepartmentId)
    missing.push({ key: "customerDepartmentId", label: "Departamento do cliente" });
  if (input.requireOriginBranch && !input.originBranchId)
    missing.push({ key: "originBranchId", label: "Filial de origem" });
  if (!input.title.trim()) missing.push({ key: "title", label: "Título" });
  if (!ticketDescriptionHasContent(input.description))
    missing.push({ key: "description", label: "Descrição" });
  return missing;
}
