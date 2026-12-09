import type { MessageVariableField } from "./message-variables";

export function scheduledMessageCustomFields(
  contactFields: MessageVariableField[] = [],
  customerFields: MessageVariableField[] = [],
) {
  return [
    ...contactFields.map((field) => ({ ...field, table: "CONTACTS" as const })),
    ...customerFields.map((field) => ({ ...field, table: "CUSTOMERS" as const })),
  ]
    .filter((field) => Boolean(field.variableKey?.trim()))
    .map((field) => ({
      label: field.label,
      variableKey: field.variableKey!,
      table: field.table,
    }));
}
