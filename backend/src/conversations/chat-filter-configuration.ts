import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { appendChatFilterConfigurationAudit } from "../control/audit-append.participant";
import { Allow, IsInt, Max, Min } from "class-validator";
import { Prisma } from "../generated/prisma";
import type { PrismaService } from "../prisma/prisma.service";
import type { AuthenticatedUser } from "../auth/auth.types";
import {
  authorizedContactListPredicate,
  parseContactListFilters,
} from "./contact-list-filter-predicate";
import { readChatContactFilterCatalog } from "../crm/chat-contact-filter-catalog.participant";
export const CHAT_FILTER_DEFAULTS = Object.freeze({
  search: true,
  instances: false,
  customers: false,
  private: true,
  groups: true,
  unread: true,
});
export const CHAT_PRINT_DEFAULTS = Object.freeze({ printLogs: false, printCorporateData: false });
export const CHAT_FILTER_DEFAULT_CONTACT_FIELDS: readonly string[] = [];
export type ChatFilterConfiguration = { [K in keyof typeof CHAT_FILTER_DEFAULTS]: boolean } & {
  printLogs: boolean;
  printCorporateData: boolean;
  contactFields?: string[];
  cardFields?: { customer: boolean; department: boolean; profile: boolean };
};
const nativeContactFields = new Set(["contactDepartment", "contactProfile", "tags"]);
export class UpdateChatFilterConfigurationDto {
  @IsInt() @Min(0) @Max(2147483646) expectedRevision!: number;
  @Allow() configuration!: unknown;
}
export function validateChatFilterConfiguration(value: unknown): ChatFilterConfiguration | null {
  if (value === null) return null;
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new BadRequestException("Configuração dos filtros do Chat inválida.");
  const row = value as Record<string, unknown>,
    keys = Object.keys(CHAT_FILTER_DEFAULTS);
  if (
    Object.keys(row).some(
      (key) =>
        !keys.includes(key) &&
        key !== "contactFields" &&
        key !== "printLogs" &&
        key !== "printCorporateData" &&
        key !== "cardFields",
    ) ||
    !keys.every(
      (key) => Object.prototype.hasOwnProperty.call(row, key) && typeof row[key] === "boolean",
    ) ||
    (row.printLogs !== undefined && typeof row.printLogs !== "boolean") ||
    (row.printCorporateData !== undefined && typeof row.printCorporateData !== "boolean")
  )
    throw new BadRequestException("Informe os filtros visuais do Chat com valores booleanos.");
  const cardFields = row.cardFields;
  if (
    cardFields !== undefined &&
    (!cardFields ||
      typeof cardFields !== "object" ||
      Array.isArray(cardFields) ||
      Object.keys(cardFields).length !== 3 ||
      !["customer", "department", "profile"].every(
        (key) => typeof (cardFields as Record<string, unknown>)[key] === "boolean",
      ))
  )
    throw new BadRequestException("Campos do card da conversa inválidos.");
  if (
    Array.isArray(row.contactFields) &&
    (row.contactFields.length > 64 || new Set(row.contactFields).size !== row.contactFields.length)
  )
    throw new BadRequestException("Campos de filtro inválidos.");
  const fields = Array.isArray(row.contactFields)
    ? row.contactFields.filter((id) => id !== "customerBranch")
    : row.contactFields;
  if (
    fields !== undefined &&
    (!Array.isArray(fields) ||
      fields.length > 64 ||
      new Set(fields).size !== fields.length ||
      fields.some(
        (id) =>
          typeof id !== "string" ||
          (!nativeContactFields.has(id) &&
            !/^additional:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)),
      ))
  )
    throw new BadRequestException("Campos de filtro inválidos.");
  return {
    ...Object.fromEntries(keys.map((key) => [key, row[key]])),
    ...CHAT_PRINT_DEFAULTS,
    printLogs: row.printLogs ?? CHAT_PRINT_DEFAULTS.printLogs,
    printCorporateData: row.printCorporateData ?? CHAT_PRINT_DEFAULTS.printCorporateData,
    cardFields: cardFields ?? { customer: true, department: true, profile: true },
    search: true,
    private: true,
    groups: true,
    unread: true,
    ...(fields !== undefined ? { contactFields: [...(fields as string[])] } : {}),
  } as ChatFilterConfiguration;
}
function assertContext(current: AuthenticatedUser) {
  // A normal operational child session may have parentSessionId (D-020); impersonation/Portal remain distinct.
  if (
    !current.tenantId ||
    current.portalAccessId ||
    current.impersonationSessionId ||
    (current.surface && current.surface !== "tenant")
  )
    throw new ForbiddenException(
      "Esta sessão não pode acessar a configuração dos filtros do Chat.",
    );
}
function response(row: { revision: number; configuration: unknown } | null, instanceCount: number) {
  let configuration: ChatFilterConfiguration | null;
  try {
    configuration = row ? validateChatFilterConfiguration(row.configuration) : null;
  } catch {
    throw new ServiceUnavailableException(
      "A configuração persistida dos filtros do Chat precisa ser revisada.",
    );
  }
  const required = false;
  const effective: ChatFilterConfiguration = {
    ...(configuration ?? {
      ...CHAT_FILTER_DEFAULTS,
      ...CHAT_PRINT_DEFAULTS,
      cardFields: { customer: false, department: false, profile: false },
      contactFields: [...CHAT_FILTER_DEFAULT_CONTACT_FIELDS],
    }),
    instances: instanceCount > 0 && (configuration?.instances ?? false),
  };
  return {
    revision: row?.revision ?? 0,
    configuration: effective,
    defaults: {
      ...CHAT_FILTER_DEFAULTS,
      ...CHAT_PRINT_DEFAULTS,
      cardFields: { customer: false, department: false, profile: false },
      contactFields: [...CHAT_FILTER_DEFAULT_CONTACT_FIELDS],
      instances: required,
    },
    instanceFilterPolicy: { required, locked: instanceCount === 0 },
  };
}
export async function readChatFilterConfiguration(
  db: Pick<PrismaService, "tenantChatFilterConfiguration" | "messagingConnection">,
  current: AuthenticatedUser,
) {
  assertContext(current);
  const row = await db.tenantChatFilterConfiguration.findUnique({
    where: { tenantId: current.tenantId },
    select: { revision: true, configuration: true },
  });
  const instanceCount = await db.messagingConnection.count({
    where: { tenantId: current.tenantId, archivedAt: null },
  });
  return response(row, instanceCount);
}
export async function saveChatFilterConfiguration(
  db: Pick<PrismaService, "$transaction">,
  current: AuthenticatedUser,
  input: UpdateChatFilterConfigurationDto,
) {
  assertContext(current);
  if (
    !Number.isSafeInteger(input.expectedRevision) ||
    input.expectedRevision < 0 ||
    input.expectedRevision >= 2147483647 ||
    !Object.prototype.hasOwnProperty.call(input, "configuration")
  )
    throw new BadRequestException("Informe a revisão e a configuração dos filtros do Chat.");
  const configuration = validateChatFilterConfiguration(input.configuration);
  return db.$transaction(async (tx) => {
    const tenant = await tx.$queryRaw<Array<{ id: string }>>(
      Prisma.sql`SELECT id FROM "tenants" WHERE id=${current.tenantId} AND status IN ('ACTIVE','TRIAL') FOR UPDATE`,
    );
    if (tenant.length !== 1) throw new ForbiddenException("Organização indisponível.");
    const existing = await tx.tenantChatFilterConfiguration.findUnique({
      where: { tenantId: current.tenantId },
      select: { revision: true, configuration: true },
    });
    if ((existing?.revision ?? 0) !== input.expectedRevision)
      throw new ConflictException({
        code: "CHAT_FILTER_CONFIGURATION_CHANGED",
        message: "A configuração foi alterada por outra pessoa. Atualize antes de salvar.",
      });
    if (configuration?.contactFields?.length) {
      const previous =
        validateChatFilterConfiguration(existing?.configuration ?? null)?.contactFields ?? [];
      const fieldsChanged =
        JSON.stringify([...previous].sort()) !==
        JSON.stringify([...configuration.contactFields].sort());
      if (fieldsChanged) {
        const catalog = await readChatContactFilterCatalog(tx, current);
        for (const id of configuration.contactFields) {
          if (nativeContactFields.has(id)) continue;
          if (
            !(current.permissions ?? []).includes("contacts.additional_fields.read") &&
            previous.includes(id)
          )
            continue;
          if (!catalog.some((field) => field.id === id && field.available))
            throw new BadRequestException(
              "Um campo adicional não está disponível para esta organização e perfil.",
            );
        }
      }
    }
    const instanceCount = await tx.messagingConnection.count({
      where: { tenantId: current.tenantId, archivedAt: null },
    });
    const effectiveConfiguration = configuration
      ? { ...configuration, instances: instanceCount > 0 && configuration.instances }
      : null;
    const saved = await tx.tenantChatFilterConfiguration.upsert({
      where: { tenantId: current.tenantId },
      create: {
        tenantId: current.tenantId,
        revision: 1,
        configuration: effectiveConfiguration ?? Prisma.DbNull,
      },
      update: {
        revision: input.expectedRevision + 1,
        configuration: effectiveConfiguration ?? Prisma.DbNull,
      },
      select: { revision: true, configuration: true },
    });
    const metadata = {
      previousRevision: input.expectedRevision,
      revision: saved.revision,
      restoredDefaults: configuration === null,
      configuration: effectiveConfiguration ?? {
        ...CHAT_FILTER_DEFAULTS,
        ...CHAT_PRINT_DEFAULTS,
        instances: false,
        cardFields: { customer: false, department: false, profile: false },
        contactFields: [],
      },
    };
    if ((await appendChatFilterConfigurationAudit(tx, current, metadata)) !== 1)
      throw new ServiceUnavailableException(
        "Não foi possível registrar a auditoria da configuração dos filtros do Chat.",
      );
    return response(saved, instanceCount);
  });
}

export async function chatContactFiltersWhere(
  db: PrismaService,
  current: AuthenticatedUser,
  serialized?: string,
): Promise<Prisma.ConversationWhereInput> {
  const entries = parseContactListFilters(serialized);
  if (!entries.length) return {};
  assertContext(current);
  const settings = await readChatFilterConfiguration(db, current);
  if (entries.some(([id]) => !settings.configuration.contactFields?.includes(id)))
    throw new BadRequestException(
      "Um filtro de contato não está mais disponível. Atualize os filtros.",
    );
  return authorizedContactListPredicate(db, current, entries);
}
