import type { Prisma } from "../generated/prisma";
import type { TemplateCustomField } from "./message-template";
export const CUSTOMER_TEMPLATE_VALUE_SELECT = {
  tenantId: true,
  customerId: true,
  fieldId: true,
  fieldTable: true,
  value: true,
  field: {
    select: {
      tenantId: true,
      table: true,
      archivedAt: true,
      label: true,
      variableKey: true,
      type: true,
      mask: true,
    },
  },
} satisfies Prisma.CustomerCustomFieldValueSelect;
type CustomerTemplateValue = Prisma.CustomerCustomFieldValueGetPayload<{
  select: typeof CUSTOMER_TEMPLATE_VALUE_SELECT;
}>;
export type TemplateCustomerReference =
  | { id: string; tenantId: string; archivedAt: Date | null }
  | null
  | undefined;
export function customerTemplateFields(
  values: CustomerTemplateValue[],
  tenantId: string,
  customerId: string,
): TemplateCustomField[] {
  return values
    .filter(
      (item) =>
        item.tenantId === tenantId &&
        item.customerId === customerId &&
        item.fieldTable === "CUSTOMERS" &&
        item.field.tenantId === tenantId &&
        item.field.table === "CUSTOMERS" &&
        !item.field.archivedAt,
    )
    .map((item) => ({
      table: "CUSTOMERS",
      label: item.field.label,
      variableKey: item.field.variableKey,
      type: item.field.type,
      mask: item.field.mask,
      value: item.value,
    }));
}
export async function loadCustomerTemplateFields(
  client: Pick<Prisma.TransactionClient, "customerCustomFieldValue">,
  tenantId: string,
  customer: TemplateCustomerReference,
  allowed: boolean,
): Promise<TemplateCustomField[]> {
  if (!allowed || !customer?.id || customer.tenantId !== tenantId || customer.archivedAt) return [];
  const values = await client.customerCustomFieldValue.findMany({
    where: {
      tenantId,
      customerId: customer.id,
      fieldTable: "CUSTOMERS",
      field: { tenantId, table: "CUSTOMERS", archivedAt: null },
    },
    select: CUSTOMER_TEMPLATE_VALUE_SELECT,
  });
  return customerTemplateFields(values, tenantId, customer.id);
}
