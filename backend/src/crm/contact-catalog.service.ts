import { isRegisteredRootTenant } from "../auth/root-tenant-registry";
import { PlanEntitlementService } from "../platform/plan-entitlement.service";
import {
  BadRequestException,
  ForbiddenException,
  Optional,
  ConflictException,
  NotFoundException,
  Inject,
  Injectable,
} from "@nestjs/common";
import type { AuthenticatedUser } from "../auth/auth.types";
import { ContactCustomFieldType, Prisma } from "../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
import { normalizeRegistrationText } from "../common/registration-case";
import {
  ConfirmDeletionDto,
  type DeletionImpactPreview,
  deletionSnapshot,
} from "../common/deletion-impact";
import { cleanNullable, nullableUpdate } from "./registration-values";
import {
  contactCustomFieldVariableKey,
  isNativeContactFieldName,
  isNativeMessageVariableKey,
  normalizeContactCustomFieldName,
} from "./contact-custom-field-identity";
import {
  ContactCatalogDto,
  ContactCustomFieldDto,
  ReorderContactCustomFieldsDto,
} from "./dto/contact-catalog.dto";
import {
  parseContactCustomFieldType,
  SUPPORTED_CONTACT_CUSTOM_FIELD_FORMATS,
  assertSupportedContactCustomFieldFormat,
  unique,
  normalizeCatalogName,
  hasDeletionVariableReference,
  handleContactCatalogUniqueError,
  isPrismaError,
} from "./contact-catalog-values";

/** Stateless catalogue operations shared by the legacy adapter and independent Directory API. */
@Injectable()
export class ContactCatalogService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Optional()
    @Inject(PlanEntitlementService)
    private readonly entitlements?: PlanEntitlementService,
  ) {}
  async customFieldCreationAccess(current: AuthenticatedUser) {
    if (!(await isRegisteredRootTenant(this.prisma, current.tenantId)))
      return { customerFieldsAllowed: false };
    const { features } = await (
      this.entitlements ?? new PlanEntitlementService(this.prisma)
    ).getEntitlements(current.tenantId);
    const chatOnly =
      features.chat === true && !features.tickets && !features.telemetry && !features.subscriptions;
    return { customerFieldsAllowed: !chatOnly };
  }
  async listContactCustomFields(
    current: AuthenticatedUser,
    table: "CONTACTS" | "CUSTOMERS" | "ALL" = "CONTACTS",
  ) {
    if (!["CONTACTS", "CUSTOMERS", "ALL"].includes(table))
      throw new BadRequestException("Tabela de campos adicionais inválida.");
    const fields = await this.prisma.contactCustomField.findMany({
      where: {
        tenantId: current.tenantId,
        archivedAt: null,
        ...(table === "ALL" ? {} : { table }),
      },
      orderBy: [{ position: "asc" }, { label: "asc" }],
    });
    return fields.map((field) => this.serializeContactCustomField(field));
  }
  async createContactCustomField(dto: ContactCustomFieldDto, current: AuthenticatedUser) {
    if (
      dto.table === "CUSTOMERS" &&
      !(await this.customFieldCreationAccess(current)).customerFieldsAllowed
    ) {
      throw new ForbiddenException(
        "A criação de campos adicionais de Cliente está disponível somente na tenant raiz com módulo compatível.",
      );
    }
    const data = this.prepareContactCustomField(dto);
    await this.assertContactCustomFieldNameAvailable(
      data.label!,
      current.tenantId,
      undefined,
      data.table,
    );
    const lastField = await this.prisma.contactCustomField.findFirst({
      where: { tenantId: current.tenantId, archivedAt: null },
      orderBy: { position: "desc" },
      select: { position: true },
    });
    const position = (lastField?.position ?? -1) + 1;
    const field = await this.createContactCustomFieldWithConflictMapping({
      tenantId: current.tenantId,
      table: data.table!,
      label: data.label!,
      normalizedName: data.normalizedName!,
      variableKey: data.variableKey!,
      type: data.type!,
      required: data.required ?? false,
      mask: data.mask,
      note: data.note,
      tabName: data.tabName!,
      groupName: data.groupName!,
      options: data.options,
      position,
    });
    return this.serializeContactCustomField(field);
  }
  async reorderContactCustomFields(dto: ReorderContactCustomFieldsDto, current: AuthenticatedUser) {
    const fieldIds = Array.from(new Set(dto.fieldIds ?? []));
    if (!fieldIds.length) throw new BadRequestException("Informe a ordem dos campos.");
    const fields = await this.prisma.contactCustomField.findMany({
      where: { tenantId: current.tenantId, id: { in: fieldIds }, archivedAt: null },
      select: { id: true },
    });
    if (fields.length !== fieldIds.length) {
      throw new BadRequestException("Alguns campos adicionais não foram encontrados.");
    }
    await this.prisma.$transaction(
      fieldIds.map((id, position) =>
        this.prisma.contactCustomField.update({ where: { id }, data: { position } }),
      ),
    );
    const updated = await this.prisma.contactCustomField.findMany({
      where: { tenantId: current.tenantId, archivedAt: null },
      orderBy: [{ position: "asc" }, { label: "asc" }],
    });
    return updated.map((field) => this.serializeContactCustomField(field));
  }
  async updateContactCustomField(
    id: string,
    dto: ContactCustomFieldDto,
    current: AuthenticatedUser,
  ) {
    const existing = await this.findContactCustomFieldOrThrow(id, current.tenantId);
    if (dto.table !== undefined && dto.table !== (existing.table ?? "CONTACTS"))
      throw new BadRequestException("A tabela do campo não pode ser alterada após sua criação.");
    if (dto.label)
      await this.assertContactCustomFieldNameAvailable(
        dto.label,
        current.tenantId,
        id,
        existing.table,
      );
    let field;
    try {
      field = await this.prisma.contactCustomField.update({
        where: { id },
        data: this.prepareContactCustomField(dto, true),
      });
    } catch (error) {
      this.rethrowContactCustomFieldUniqueConflict(error);
      throw error;
    }
    return this.serializeContactCustomField(field);
  }
  async deleteContactCustomField(id: string, dto: ConfirmDeletionDto, current: AuthenticatedUser) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw(
        Prisma.sql`SELECT id FROM "contact_custom_fields" WHERE id = ${id} AND "tenantId" = ${current.tenantId} FOR UPDATE`,
      );
      const impact = await this.buildCustomFieldDeletionPreview(id, current.tenantId, tx);
      if (impact.snapshotToken !== dto.snapshotToken) {
        return {
          status: "changed" as const,
          impact,
          message: "Os usos deste campo mudaram. Revise os dados antes de confirmar novamente.",
        };
      }
      if (impact.blockedReason) throw new BadRequestException(impact.blockedReason);
      if (
        impact.record.identifiers.some(
          (item) => item.label === "Tabela" && item.value === "CLIENTES",
        )
      ) {
        await tx.customerCustomFieldValue.deleteMany({
          where: { tenantId: current.tenantId, fieldId: id },
        });
      } else {
        await tx.contactCustomFieldValue.deleteMany({
          where: { tenantId: current.tenantId, fieldId: id },
        });
      }
      await tx.contactCustomField.delete({ where: { id } });
      return { status: "deleted" as const };
    });
  }
  customFieldDeletionPreview(id: string, current: AuthenticatedUser) {
    return this.buildCustomFieldDeletionPreview(id, current.tenantId);
  }
  async listContactDepartments(current: AuthenticatedUser) {
    const rows = await this.prisma.contactDepartment.findMany({
      where: { tenantId: current.tenantId, archivedAt: null },
      orderBy: { name: "asc" },
      include: { _count: { select: { contacts: true } } },
    });
    return rows.map((item) => this.serializeContactCatalog(item));
  }
  async createContactDepartment(dto: ContactCatalogDto, current: AuthenticatedUser) {
    const name = dto.name
      ? await normalizeRegistrationText(
          this.prisma,
          current.tenantId,
          "contactDepartments",
          dto.name,
        )
      : "";
    if (!name) throw new BadRequestException("Informe o nome.");
    await this.assertContactCatalogNameAvailable("department", name, current.tenantId);
    const normalizedName = normalizeCatalogName(name);
    try {
      const archived = await this.prisma.contactDepartment.findFirst({
        where: {
          tenantId: current.tenantId,
          normalizedName,
          archivedAt: { not: null },
        },
      });
      const item = archived
        ? await this.prisma.contactDepartment.update({
            where: { id: archived.id },
            data: {
              name,
              normalizedName,
              description: cleanNullable(dto.description),
              color: dto.color || "#3B82F6",
              archivedAt: null,
            },
          })
        : await this.prisma.contactDepartment.create({
            data: {
              tenantId: current.tenantId,
              name,
              normalizedName,
              description: cleanNullable(dto.description),
              color: dto.color || "#3B82F6",
            },
          });
      return this.serializeContactCatalog(item);
    } catch (error) {
      handleContactCatalogUniqueError(error, "department", name);
    }
  }
  async updateContactDepartment(id: string, dto: ContactCatalogDto, current: AuthenticatedUser) {
    await this.assertContactCatalog("department", id, current.tenantId);
    const name = dto.name
      ? await normalizeRegistrationText(
          this.prisma,
          current.tenantId,
          "contactDepartments",
          dto.name,
        )
      : undefined;
    if (name)
      await this.assertContactCatalogNameAvailable("department", name, current.tenantId, id);
    const item = await this.prisma.contactDepartment.update({
      where: { id },
      data: {
        name,
        normalizedName: name ? normalizeCatalogName(name) : undefined,
        description: nullableUpdate(dto.description),
        color: dto.color,
      },
    });
    return this.serializeContactCatalog(item);
  }
  async deleteContactDepartment(id: string, current: AuthenticatedUser) {
    await this.assertContactCatalog("department", id, current.tenantId);
    const item = await this.prisma.$transaction(async (tx) => {
      await tx.contact.updateMany({
        where: { tenantId: current.tenantId, contactDepartmentId: id },
        data: { contactDepartmentId: null },
      });
      return tx.contactDepartment.update({
        where: { id },
        data: { archivedAt: new Date() },
      });
    });
    return this.serializeContactCatalog(item);
  }
  async listContactProfiles(current: AuthenticatedUser) {
    const rows = await this.prisma.contactProfile.findMany({
      where: { tenantId: current.tenantId, archivedAt: null },
      orderBy: { name: "asc" },
      include: { _count: { select: { contacts: true } } },
    });
    return rows.map((item) => this.serializeContactCatalog(item));
  }
  async createContactProfile(dto: ContactCatalogDto, current: AuthenticatedUser) {
    const name = dto.name
      ? await normalizeRegistrationText(this.prisma, current.tenantId, "contactProfiles", dto.name)
      : "";
    if (!name) throw new BadRequestException("Informe o nome.");
    await this.assertContactCatalogNameAvailable("profile", name, current.tenantId);
    const normalizedName = normalizeCatalogName(name);
    try {
      const archived = await this.prisma.contactProfile.findFirst({
        where: {
          tenantId: current.tenantId,
          normalizedName,
          archivedAt: { not: null },
        },
      });
      const item = archived
        ? await this.prisma.contactProfile.update({
            where: { id: archived.id },
            data: {
              name,
              normalizedName,
              description: cleanNullable(dto.description),
              color: dto.color || "#3B82F6",
              archivedAt: null,
            },
          })
        : await this.prisma.contactProfile.create({
            data: {
              tenantId: current.tenantId,
              name,
              normalizedName,
              description: cleanNullable(dto.description),
              color: dto.color || "#3B82F6",
            },
          });
      return this.serializeContactCatalog(item);
    } catch (error) {
      handleContactCatalogUniqueError(error, "profile", name);
    }
  }
  async updateContactProfile(id: string, dto: ContactCatalogDto, current: AuthenticatedUser) {
    await this.assertContactCatalog("profile", id, current.tenantId);
    const name = dto.name
      ? await normalizeRegistrationText(this.prisma, current.tenantId, "contactProfiles", dto.name)
      : undefined;
    if (name) await this.assertContactCatalogNameAvailable("profile", name, current.tenantId, id);
    const item = await this.prisma.contactProfile.update({
      where: { id },
      data: {
        name,
        normalizedName: name ? normalizeCatalogName(name) : undefined,
        description: nullableUpdate(dto.description),
        color: dto.color,
      },
    });
    return this.serializeContactCatalog(item);
  }
  async deleteContactProfile(id: string, current: AuthenticatedUser) {
    await this.assertContactCatalog("profile", id, current.tenantId);
    const item = await this.prisma.$transaction(async (tx) => {
      await tx.contact.updateMany({
        where: { tenantId: current.tenantId, contactProfileId: id },
        data: { contactProfileId: null },
      });
      return tx.contactProfile.update({
        where: { id },
        data: { archivedAt: new Date() },
      });
    });
    return this.serializeContactCatalog(item);
  }
  async buildCustomFieldDeletionPreview(
    id: string,
    tenantId: string,
    db: Pick<
      Prisma.TransactionClient,
      | "contactCustomField"
      | "contactCustomFieldValue"
      | "customerCustomFieldValue"
      | "quickReply"
      | "campaign"
      | "automationRule"
      | "schedule"
    > = this.prisma,
  ): Promise<DeletionImpactPreview> {
    const field = await db.contactCustomField.findFirst({
      where: { id, tenantId, archivedAt: null },
    });
    if (!field) throw new NotFoundException("Campo adicional não encontrado.");
    const customerField = field.table === "CUSTOMERS";
    const [values, quickReplies, campaigns, automations, schedules] = await Promise.all([
      customerField
        ? db.customerCustomFieldValue
            .findMany({
              where: { tenantId, fieldId: id },
              orderBy: { createdAt: "asc" },
              select: { id: true, updatedAt: true, customer: { select: { id: true, name: true } } },
            })
            .then((rows) => rows.map((row) => ({ ...row, contact: row.customer })))
        : db.contactCustomFieldValue.findMany({
            where: { tenantId, fieldId: id },
            orderBy: { createdAt: "asc" },
            select: { id: true, updatedAt: true, contact: { select: { id: true, name: true } } },
          }),
      db.quickReply.findMany({
        where: { tenantId, archivedAt: null },
        select: { id: true, title: true, content: true, messages: true, updatedAt: true },
      }),
      db.campaign.findMany({
        where: { tenantId, archivedAt: null },
        select: { id: true, name: true, messageText: true, updatedAt: true },
      }),
      db.automationRule.findMany({
        where: { tenantId, archivedAt: null },
        select: { id: true, name: true, matchText: true, responseText: true, updatedAt: true },
      }),
      db.schedule.findMany({
        where: { tenantId },
        select: { id: true, payload: true, updatedAt: true },
      }),
    ]);
    const token = `{{${customerField ? "cliente" : "contato"}.${field.variableKey}}}`;
    const tokens = customerField ? [token] : [token, `{{${field.variableKey}}}`];
    const references = [
      ...quickReplies
        .filter((item) => hasDeletionVariableReference([item.content, item.messages], tokens))
        .map((item) => ({
          id: `quick-reply:${item.id}`,
          label: item.title,
          kind: "Mensagem rápida",
          updatedAt: item.updatedAt,
        })),
      ...campaigns
        .filter((item) => hasDeletionVariableReference(item.messageText, tokens))
        .map((item) => ({
          id: `campaign:${item.id}`,
          label: item.name,
          kind: "Campanha",
          updatedAt: item.updatedAt,
        })),
      ...automations
        .filter((item) => hasDeletionVariableReference([item.matchText, item.responseText], tokens))
        .map((item) => ({
          id: `automation:${item.id}`,
          label: item.name,
          kind: "Automação",
          updatedAt: item.updatedAt,
        })),
      ...schedules
        .filter((item) => hasDeletionVariableReference(item.payload, tokens))
        .map((item) => ({
          id: `schedule:${item.id}`,
          label: item.id,
          kind: "Agendamento",
          updatedAt: item.updatedAt,
        })),
    ];
    const blockedReason = references.length
      ? "Este campo é usado em conteúdos ativos. Remova as variáveis indicadas antes de excluí-lo."
      : undefined;
    return {
      snapshotToken: deletionSnapshot({
        id: field.id,
        updatedAt: field.updatedAt,
        table: field.table ?? "CONTACTS",
        values: values.map((item) => [item.id, item.updatedAt]),
        references: references.map((item) => [item.id, item.updatedAt]),
      }),
      title: "Excluir Campo Adicional?",
      prompt: blockedReason
        ? "A exclusão foi bloqueada para não corromper mensagens ou regras que usam esta variável."
        : "Os valores armazenados para este campo serão excluídos definitivamente.",
      record: {
        name: field.label,
        identifiers: [
          { label: "Variável", value: token },
          ...(customerField ? [{ label: "Tabela", value: "CLIENTES" }] : []),
        ],
      },
      dependencies: [
        {
          id: "values",
          label: "Valores preenchidos",
          count: values.length,
          operation: "delete",
          operationLabel: customerField
            ? "Os valores serão excluídos; os clientes serão preservados."
            : "Os valores serão excluídos; os contatos serão preservados.",
          items: values.slice(0, 10).map((item) => ({
            id: item.id,
            label: item.contact.name,
          })),
          hasMore: values.length > 10,
        },
        {
          id: "templates",
          label: "Conteúdos que usam a variável",
          count: references.length,
          operation: "unlink",
          operationLabel: references.length
            ? "Os conteúdos indicados precisam ser corrigidos antes da exclusão."
            : "Nenhum conteúdo textual será afetado.",
          items: references.slice(0, 10).map((item) => ({
            id: item.id,
            label: item.label,
            description: item.kind,
          })),
          hasMore: references.length > 10,
        },
      ],
      consequences: [
        {
          id: "field-values",
          text: "A definição do campo e todos os seus valores serão excluídos definitivamente.",
          irreversible: true,
        },
      ],
      confirmation: {
        level: "standard",
        confirmLabel: "Confirmar",
      },
      blockedReason,
    };
  }
  async assertContactCatalog(kind: "department" | "profile", id: string, tenantId: string) {
    const item =
      kind === "department"
        ? await this.prisma.contactDepartment.findFirst({
            where: { id, tenantId, archivedAt: null },
          })
        : await this.prisma.contactProfile.findFirst({
            where: { id, tenantId, archivedAt: null },
          });
    if (!item) throw new NotFoundException("Item não encontrado.");
  }
  async assertContactCatalogNameAvailable(
    kind: "department" | "profile",
    name: string,
    tenantId: string,
    ignoreId?: string,
  ) {
    const cleanName = name.trim().replace(/\s+/g, " ");
    const normalizedName = normalizeCatalogName(cleanName);
    const duplicate =
      kind === "department"
        ? await this.prisma.contactDepartment.findFirst({
            where: {
              tenantId,
              archivedAt: null,
              normalizedName,
              ...(ignoreId ? { id: { not: ignoreId } } : {}),
            },
            select: { id: true },
          })
        : await this.prisma.contactProfile.findFirst({
            where: {
              tenantId,
              archivedAt: null,
              normalizedName,
              ...(ignoreId ? { id: { not: ignoreId } } : {}),
            },
            select: { id: true },
          });
    if (duplicate) {
      throw new ConflictException({
        code:
          kind === "department"
            ? "CONTACT_DEPARTMENT_ALREADY_EXISTS"
            : "CONTACT_PROFILE_ALREADY_EXISTS",
        message:
          kind === "department"
            ? `Departamento do Contato "${cleanName}" já existente.`
            : `Perfil do Contato "${cleanName}" já existente.`,
      });
    }
  }
  async assertContactCustomFieldNameAvailable(
    label: string,
    tenantId: string,
    ignoreId?: string,
    table: "CONTACTS" | "CUSTOMERS" = "CONTACTS",
  ) {
    const cleanLabel = label.normalize("NFKC").trim().replace(/\s+/gu, " ");
    const variableKey = contactCustomFieldVariableKey(cleanLabel);
    if (
      !variableKey ||
      isNativeContactFieldName(cleanLabel) ||
      isNativeMessageVariableKey(variableKey)
    ) {
      this.throwContactCustomFieldConflict();
    }
    const duplicate = await this.prisma.contactCustomField.findFirst({
      where: {
        tenantId,
        table,
        OR: [
          { normalizedName: normalizeContactCustomFieldName(cleanLabel) },
          ...(!ignoreId ? [{ variableKey }] : []),
        ],
        ...(ignoreId ? { id: { not: ignoreId } } : {}),
      },
      select: { id: true },
    });
    if (duplicate) this.throwContactCustomFieldConflict();
  }
  prepareContactCustomField(dto: ContactCustomFieldDto, partial = false) {
    const label = dto.label?.normalize("NFKC").trim().replace(/\s+/gu, " ");
    if (!partial && !label) throw new BadRequestException("Informe o nome do campo.");
    const type = dto.type
      ? parseContactCustomFieldType(dto.type)
      : partial
        ? undefined
        : ContactCustomFieldType.TEXT;
    const rawOptions = type === ContactCustomFieldType.LIST ? (dto.options ?? []) : [];
    const normalizedOptions = rawOptions.map((item) => item.trim());
    if (type === ContactCustomFieldType.LIST && normalizedOptions.some((item) => !item)) {
      throw new BadRequestException("Preencha ou remova as opcoes vazias da lista.");
    }
    const options = type === ContactCustomFieldType.LIST ? unique(normalizedOptions) : [];
    if (type === ContactCustomFieldType.LIST && options.length !== normalizedOptions.length) {
      throw new BadRequestException("Nao e permitido repetir opcoes da lista.");
    }
    if (type === ContactCustomFieldType.LIST && options.length === 0) {
      throw new BadRequestException("Informe ao menos uma opcao para a lista.");
    }
    const tabName =
      dto.tabName === undefined ? (partial ? undefined : "Dados Adicionais") : dto.tabName.trim();
    if (dto.tabName !== undefined && !tabName) {
      throw new BadRequestException("Informe a aba do campo.");
    }
    const groupName =
      dto.groupName === undefined ? (partial ? undefined : "") : dto.groupName.trim();
    if (tabName?.toLowerCase() === "geral") {
      throw new BadRequestException("A aba Geral é reservada para os campos padrão do contato.");
    }
    if (groupName?.toLowerCase() === "dados do contato") {
      throw new BadRequestException(
        "Este agrupamento é reservado para os campos padrão do contato.",
      );
    }
    const mask =
      type === ContactCustomFieldType.NUMBER
        ? (cleanNullable(dto.mask) ?? "0,00")
        : type === ContactCustomFieldType.TEXT ||
            type === ContactCustomFieldType.DATE ||
            type === ContactCustomFieldType.LIST ||
            type === ContactCustomFieldType.CHECKBOX
          ? cleanNullable(dto.mask)
          : null;
    if (type === ContactCustomFieldType.TEXT && mask) {
      assertSupportedContactCustomFieldFormat(mask);
    }
    return {
      table: dto.table ?? (partial ? undefined : ("CONTACTS" as const)),
      label: label || undefined,
      normalizedName: label ? normalizeContactCustomFieldName(label) : undefined,
      variableKey: !partial && label ? contactCustomFieldVariableKey(label) : undefined,
      type,
      required: dto.required,
      mask,
      note: nullableUpdate(dto.note),
      tabName,
      groupName,
      options,
    };
  }
  async findContactCustomFieldOrThrow(id: string, tenantId: string) {
    const field = await this.prisma.contactCustomField.findFirst({
      where: { id, tenantId, archivedAt: null },
    });
    if (!field) throw new NotFoundException("Campo adicional não encontrado.");
    return field;
  }
  async createContactCustomFieldWithConflictMapping(
    data: Prisma.ContactCustomFieldUncheckedCreateInput,
  ) {
    try {
      return await this.prisma.contactCustomField.create({ data });
    } catch (error) {
      this.rethrowContactCustomFieldUniqueConflict(error);
      throw error;
    }
  }
  rethrowContactCustomFieldUniqueConflict(error: unknown): never | void {
    if (
      (
        error as {
          code?: string;
        } | null
      )?.code === "P2002"
    ) {
      this.throwContactCustomFieldConflict();
    }
  }
  throwContactCustomFieldConflict(): never {
    throw new ConflictException({
      code: "CONTACT_CUSTOM_FIELD_ALREADY_EXISTS",
      message: "Já existe um campo com este nome. Informe um nome diferente.",
    });
  }
  serializeContactCustomField(field: {
    table?: "CONTACTS" | "CUSTOMERS";
    id: string;
    tenantId: string;
    label: string;
    variableKey: string;
    type: ContactCustomFieldType;
    required: boolean;
    mask: string | null;
    note: string | null;
    tabName: string;
    groupName: string;
    options: string[];
    position: number;
    createdAt?: Date;
    updatedAt?: Date;
    archivedAt?: Date | null;
  }) {
    return {
      id: field.id,
      tenantId: field.tenantId,
      label: field.label,
      variableKey: field.variableKey,
      qualifiedVariableKey: `${field.table === "CUSTOMERS" ? "cliente" : "contato"}.${field.variableKey}`,
      table: field.table ?? "CONTACTS",
      type: field.type.toLowerCase(),
      required: field.required,
      mask: field.mask,
      note: field.note,
      tabName:
        field.tabName?.toLowerCase() === "geral"
          ? "Dados Adicionais"
          : field.tabName || "Dados Adicionais",
      groupName: field.groupName?.toLowerCase() === "dados do contato" ? "" : field.groupName || "",
      options: field.options,
      position: field.position,
      createdAt: field.createdAt,
      updatedAt: field.updatedAt,
      archivedAt: field.archivedAt,
    };
  }
  serializeContactCatalog(item: {
    id: string;
    tenantId: string;
    name: string;
    description: string | null;
    color: string;
    archivedAt?: Date | null;
    createdAt?: Date;
    updatedAt?: Date;
    _count?: {
      contacts: number;
    };
  }) {
    return {
      id: item.id,
      tenantId: item.tenantId,
      nome: item.name,
      descricao: item.description,
      cor: item.color,
      archivedAt: item.archivedAt,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
      contactCount: item._count?.contacts,
    };
  }
}
