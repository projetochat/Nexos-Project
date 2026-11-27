import type { PrismaService } from "../prisma/prisma.service";
/** Definition metadata only: no customer/contact value relation is selected. */
export async function readTableDictionaryCustomFields(
  db: Pick<PrismaService, "contactCustomField">,
  tenantId: string,
) {
  const rows = await db.contactCustomField.findMany({
    where: { tenantId, archivedAt: null },
    orderBy: [{ table: "asc" }, { position: "asc" }, { label: "asc" }],
    select: {
      id: true,
      label: true,
      table: true,
      variableKey: true,
      type: true,
      required: true,
      mask: true,
      note: true,
      tabName: true,
      groupName: true,
      options: true,
      position: true,
    },
  });
  return rows.map((field) => ({
    ...field,
    qualifiedVariableKey: `${field.table === "CUSTOMERS" ? "cliente" : "contato"}.${field.variableKey}`,
  }));
}
