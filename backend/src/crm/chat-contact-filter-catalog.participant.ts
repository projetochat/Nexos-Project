import { BadRequestException } from "@nestjs/common";
import type { Prisma } from "../generated/prisma";
import { ForbiddenException } from "@nestjs/common";
import type { PrismaService } from "../prisma/prisma.service";
import type { AuthenticatedUser } from "../auth/auth.types";

type ReadCatalog = Pick<
  PrismaService,
  "contactCustomField" | "customerBranch" | "customerDepartment" | "contactProfile" | "tag"
>;
export async function readChatContactFilterCatalog(db: ReadCatalog, current: AuthenticatedUser) {
  if (
    !current.tenantId ||
    current.portalAccessId ||
    current.impersonationSessionId ||
    (current.surface && current.surface !== "tenant")
  )
    throw new ForbiddenException("Esta sessão não pode acessar os campos de filtro de Contatos.");
  const permissions = current.permissions ?? [];
  const contacts = permissions.includes("contacts.read");
  const tags = permissions.includes("chat.tags.read") || permissions.includes("contacts.update");
  const tenantId = current.tenantId;
  const [branches, departments, profiles, labels, additional] = await Promise.all([
    contacts
      ? db.customerBranch.findMany({
          where: {
            tenantId,
            archivedAt: null,
            status: "ACTIVE",
            customer: { tenantId, archivedAt: null },
          },
          select: { id: true, name: true, customer: { select: { name: true } } },
          orderBy: { name: "asc" },
        })
      : [],
    contacts
      ? db.customerDepartment.findMany({
          where: {
            tenantId,
            archivedAt: null,
            active: true,
            customer: { tenantId, archivedAt: null },
          },
          select: { id: true, name: true, customer: { select: { name: true } } },
          orderBy: { name: "asc" },
        })
      : [],
    contacts
      ? db.contactProfile.findMany({
          where: { tenantId, archivedAt: null },
          select: { id: true, name: true },
          orderBy: { name: "asc" },
        })
      : [],
    tags
      ? db.tag.findMany({
          where: { tenantId, archivedAt: null, active: true },
          select: { id: true, name: true },
          orderBy: { name: "asc" },
        })
      : [],
    permissions.includes("contacts.additional_fields.read")
      ? db.contactCustomField.findMany({
          where: { tenantId, table: "CONTACTS", type: "LIST", archivedAt: null },
          select: { id: true, label: true, options: true },
          orderBy: [{ position: "asc" }, { id: "asc" }],
        })
      : [],
  ]);
  const options = (rows: Array<{ id: string; name: string; customer?: { name: string } }>) =>
    rows.map((row) => ({
      value: row.id,
      label: row.customer ? `${row.customer.name} · ${row.name}` : row.name,
    }));
  return [
    {
      id: "contactDepartment",
      label: "Departamento do Contato",
      available: contacts,
      options: options(departments),
    },
    {
      id: "customerBranch",
      label: "Filial do Cliente",
      available: contacts,
      options: options(branches),
    },
    {
      id: "contactProfile",
      label: "Perfil do Contato",
      available: contacts,
      options: options(profiles),
    },
    { id: "tags", label: "Etiquetas", available: tags, options: options(labels) },
    ...additional.map((field) => ({
      id: `additional:${field.id}`,
      label: `${field.label} (adicional)`,
      available: true,
      options: field.options.map((value) => ({ value, label: value })),
    })),
  ];
}

type CatalogDatabase = Parameters<typeof readChatContactFilterCatalog>[0];
export function parseContactListFilters(serialized?: string): Array<[string, unknown]> {
  if (!serialized) return [];
  let values: unknown;
  try {
    values = JSON.parse(serialized);
  } catch {
    throw new BadRequestException("Filtros de contato inválidos.");
  }
  if (
    !values ||
    typeof values !== "object" ||
    Array.isArray(values) ||
    Object.keys(values).length > 64
  )
    throw new BadRequestException("Filtros de contato inválidos.");
  return Object.entries(values);
}
export async function authorizedContactPredicate(
  db: CatalogDatabase,
  current: AuthenticatedUser,
  entries: Array<[string, unknown]>,
): Promise<Prisma.ContactWhereInput> {
  const catalog = await readChatContactFilterCatalog(db, current);
  const conditions: Prisma.ContactWhereInput[] = [{ tenantId: current.tenantId, archivedAt: null }];
  for (const [id, value] of entries) {
    const field = catalog.find((field) => field.id === id && field.available);
    if (
      !field ||
      typeof value !== "string" ||
      !field.options.some((option) => option.value === value)
    )
      throw new BadRequestException(
        "Um filtro de contato não está mais disponível. Atualize os filtros.",
      );
    if (id === "contactDepartment") conditions.push({ customerDepartmentId: value });
    else if (id === "customerBranch") conditions.push({ customerBranchId: value });
    else if (id === "contactProfile") conditions.push({ contactProfileId: value });
    else if (id === "tags")
      conditions.push({
        tags: {
          some: {
            tenantId: current.tenantId,
            tagId: value,
            tag: { tenantId: current.tenantId, archivedAt: null, active: true },
          },
        },
      });
    else
      conditions.push({
        customFieldValues: {
          some: {
            tenantId: current.tenantId,
            fieldId: id.slice("additional:".length),
            value,
            field: {
              tenantId: current.tenantId,
              table: "CONTACTS",
              type: "LIST",
              archivedAt: null,
            },
          },
        },
      });
  }
  return { AND: conditions };
}
