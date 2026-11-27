import { foldedSearchWhere } from "../common/search-where";
import {
  authorizedContactPredicate,
  parseContactListFilters,
} from "./chat-contact-filter-catalog.participant";
import {
  normalizeContactCustomFieldValue,
  isCityContactCustomField,
  validContactListValue,
} from "./custom-field-values";
import { deactivateContactPortalAccess } from "../auth/provisioning/contact-deactivation.participant";
import { ContactReadService, contactInclude } from "./contact-read.service";
import { unique, isPrismaError } from "./contact-catalog-values";
import { CustomerRegistryService } from "./customer-registry.service";
import {
  pagination,
  paginated,
  cleanNullable,
  normalizeNullableEmail,
  nullableUpdate,
  normalizeEmailUpdate,
} from "./registration-values";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
} from "@nestjs/common";
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from "class-validator";
import type { AuthenticatedUser } from "../auth/auth.types";
import { canReadContactAdditionalFields } from "../auth/contact-additional-fields-access";
import {
  ContactCustomFieldType,
  MessagingConnectionStatus,
  MessagingProviderType,
  Prisma,
} from "../generated/prisma";
import { normalizeRegistrationText } from "../common/registration-case";
import { ConfirmDeletionDto } from "../common/deletion-impact";
import {
  isHtmlContactCustomField,
  sanitizeContactCustomFieldHtml,
} from "./contact-custom-field-html";
import { CreateContactDto } from "./dto/create-contact.dto";
import { ListContactsQueryDto } from "./dto/list-contacts-query.dto";
import { PaginationDto } from "./dto/pagination.dto";
import { UpdateContactDto } from "./dto/update-contact.dto";
import {
  contactPhoneDuplicateCandidates,
  groupContactIdentityFromPhone,
  normalizePhone,
} from "./phone-normalization";
import type {
  ContactEnrichmentPort,
  DirectoryEventsPort,
  DirectoryAgendaPort,
} from "../directory/directory-ports";
import type { ContactPurgePort } from "../contracts/directory-chat.v1";
import { PlanEntitlementService } from "../platform/plan-entitlement.service";
import { LocationsService } from "../locations/locations.service";
import { PrismaService } from "../prisma/prisma.service";
import { saveContactRoutingConfiguration } from "../conversations/contact-routing-configuration.participant";
import type { UpdateContactRoutingDto } from "./dto/update-contact-routing.dto";
export class ContactManagementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: DirectoryEventsPort,
    private readonly entitlements: PlanEntitlementService,
    private readonly profilePictures: ContactEnrichmentPort,
    private readonly evolution: DirectoryAgendaPort,
    private readonly conversationPurge: ContactPurgePort,
    private readonly locations: LocationsService,
  ) {}

  async routingConfiguration(id: string, current: AuthenticatedUser) {
    await this.entitlements.assertFeature(current.tenantId, "chat");
    await this.findContactOrThrow(id, current.tenantId);
    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>(
        Prisma.sql`SELECT id FROM contacts WHERE "tenantId"=${current.tenantId} AND id=${id} AND "archivedAt" IS NULL FOR SHARE`,
      );
      if (!locked.length) throw new BadRequestException("Contato não encontrado.");
      const [rule] = await tx.$queryRaw<
        Array<{
          preferredMembershipId: string | null;
          allowVacationSubstitution: boolean;
          version: number;
        }>
      >(
        Prisma.sql`SELECT "preferredMembershipId","allowVacationSubstitution",version FROM contact_routing_preferences WHERE "tenantId"=${current.tenantId} AND "contactId"=${id}`,
      );
      const members = await tx.tenantMembership.findMany({
        where: {
          tenantId: current.tenantId,
          status: "ACTIVE",
          user: { status: "ACTIVE" },
          role: {
            active: true,
            OR: [
              { key: "tenant_admin" },
              { permissions: { some: { permissionId: "messages.send" } } },
            ],
          },
        },
        select: { id: true, presentationName: true, user: { select: { email: true } } },
        orderBy: { presentationName: "asc" },
      });
      return {
        ...(rule ?? { preferredMembershipId: null, allowVacationSubstitution: false, version: 0 }),
        members: members.map((member) => ({
          id: member.id,
          name: member.presentationName || member.user.email,
        })),
      };
    });
  }

  async updateRoutingConfiguration(
    id: string,
    dto: UpdateContactRoutingDto,
    current: AuthenticatedUser,
  ) {
    await this.entitlements.assertFeature(current.tenantId, "chat");
    const result = await this.prisma.$transaction((tx) =>
      saveContactRoutingConfiguration(tx, current.tenantId, id, current.membershipId, dto),
    );
    await this.realtime.publishContactUpdated({ tenantId: current.tenantId, contactId: id });
    return result;
  }

  async listCustomerContacts(id: string, current: AuthenticatedUser) {
    await this.findCustomerOrThrow(id, current.tenantId);
    const contacts = await this.prisma.contact.findMany({
      where: {
        tenantId: current.tenantId,
        customerId: id,
        archivedAt: null,
        NOT: { normalizedPhone: { startsWith: "group:" } },
      },
      orderBy: [{ name: "asc" }],
      include: contactInclude,
    });
    await this.profilePictures.enqueueMissing({
      tenantId: current.tenantId,
      contacts,
    });
    return contacts.map((contact) =>
      this.serializeContact(contact, {
        additionalFieldsViewer: current,
      }),
    );
  }

  async listContacts(query: ListContactsQueryDto, current: AuthenticatedUser) {
    const { page, pageSize, skip } = pagination(query);
    const where = await this.configuredContactListWhere(query, current);
    const orderBy = contactListOrderBy(query.sortBy, query.sortDirection);

    if (query.sortBy === "instance") {
      const [orderRows, total, connections] = await this.prisma.$transaction([
        this.prisma.contact.findMany({
          where,
          select: { id: true, name: true, instance: true, instanceIds: true, createdAt: true },
        }),
        this.prisma.contact.count({ where }),
        this.prisma.messagingConnection.findMany({
          where: { tenantId: current.tenantId, archivedAt: null },
          select: { id: true, name: true, externalReference: true },
        }),
      ]);
      const orderedIds = orderContactIdsByInstance(orderRows, connections);
      if (query.sortDirection === "desc") orderedIds.reverse();
      const pageIds = orderedIds.slice(skip, skip + pageSize);
      const unorderedItems = pageIds.length
        ? await this.prisma.contact.findMany({
            where: { AND: [where, { id: { in: pageIds } }] },
            include: contactInclude,
          })
        : [];
      const byId = new Map(unorderedItems.map((contact) => [contact.id, contact]));
      const items = pageIds.flatMap((id) => {
        const contact = byId.get(id);
        return contact ? [contact] : [];
      });

      await this.profilePictures.enqueueMissing({ tenantId: current.tenantId, contacts: items });
      return paginated(
        items.map((contact) =>
          this.serializeContact(contact, {
            additionalFieldsViewer: current,
          }),
        ),
        total,
        page,
        pageSize,
      );
    }

    if (query.priorityInstance?.trim()) {
      const priorityKeys = await this.resolveInstanceFilterKeys(
        query.priorityInstance,
        current.tenantId,
      );
      const priorityMatch: Prisma.ContactWhereInput = {
        OR: [{ instance: { in: priorityKeys } }, { instanceIds: { hasSome: priorityKeys } }],
      };
      const priorityWhere: Prisma.ContactWhereInput = { AND: [where, priorityMatch] };
      const regularWhere: Prisma.ContactWhereInput = {
        AND: [where, { NOT: priorityMatch }],
      };
      const [priorityTotal, total] = await this.prisma.$transaction([
        this.prisma.contact.count({ where: priorityWhere }),
        this.prisma.contact.count({ where }),
      ]);
      const prioritySkip = Math.min(skip, priorityTotal);
      const priorityTake = Math.min(pageSize, Math.max(0, priorityTotal - prioritySkip));
      const regularSkip = Math.max(0, skip - priorityTotal);
      const regularTake = pageSize - priorityTake;
      const [priorityItems, regularItems] = await this.prisma.$transaction([
        this.prisma.contact.findMany({
          where: priorityWhere,
          orderBy,
          skip: prioritySkip,
          take: priorityTake,
          include: contactInclude,
        }),
        this.prisma.contact.findMany({
          where: regularWhere,
          orderBy,
          skip: regularSkip,
          take: regularTake,
          include: contactInclude,
        }),
      ]);
      const items = [...priorityItems, ...regularItems];

      await this.profilePictures.enqueueMissing({
        tenantId: current.tenantId,
        contacts: items,
      });

      return paginated(
        items.map((contact) =>
          this.serializeContact(contact, {
            additionalFieldsViewer: current,
          }),
        ),
        total,
        page,
        pageSize,
      );
    }

    const [items, total] = await this.prisma.$transaction([
      this.prisma.contact.findMany({
        where,
        orderBy,
        skip,
        take: pageSize,
        include: contactInclude,
      }),
      this.prisma.contact.count({ where }),
    ]);

    await this.profilePictures.enqueueMissing({
      tenantId: current.tenantId,
      contacts: items,
    });
    await this.profilePictures.enqueuePlaceholderNames({
      tenantId: current.tenantId,
      contacts: items,
    });

    return paginated(
      items.map((contact) =>
        this.serializeContact(contact, {
          additionalFieldsViewer: current,
        }),
      ),
      total,
      page,
      pageSize,
    );
  }

  async listContactsForGroupPicker(query: PaginationDto, current: AuthenticatedUser) {
    const page = Math.max(1, query.page ?? 1);
    const pageSize = Math.min(50, Math.max(1, query.pageSize ?? 50));
    const q = query.q?.trim();
    const digits = q?.replace(/\D/g, "") ?? "";
    const accentInsensitiveContactIds = q
      ? await this.findContactsByAccentInsensitiveText(current.tenantId, q)
      : [];
    const where: Prisma.ContactWhereInput = await foldedSearchWhere(
      this.prisma,
      "Contact",
      { tenantId: current.tenantId },
      {
        tenantId: current.tenantId,
        archivedAt: null,
        active: true,
        NOT: { normalizedPhone: { startsWith: "group:" } },
        ...(q
          ? {
              OR: [
                { id: { in: accentInsensitiveContactIds } },
                { name: { contains: q, mode: "insensitive" } },
                { phone: { contains: q, mode: "insensitive" } },
                ...(digits ? [{ normalizedPhone: { contains: digits } }] : []),
              ],
            }
          : {}),
      },
    );
    const [items, total] = await this.prisma.$transaction([
      this.prisma.contact.findMany({
        where,
        select: { id: true, name: true, phone: true, normalizedPhone: true, avatarUrl: true },
        orderBy: { name: "asc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.contact.count({ where }),
    ]);
    return paginated(
      items.map((contact) => ({
        id: contact.id,
        nome: contact.name,
        telefone: contact.phone,
        normalizedPhone: contact.normalizedPhone,
        avatar_url: contact.avatarUrl,
      })),
      total,
      page,
      pageSize,
    );
  }

  async listContactsForMessagePicker(query: ListContactsQueryDto, current: AuthenticatedUser) {
    const page = Math.max(1, query.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, query.pageSize ?? 100));
    const q = query.q?.trim();
    const digits = q?.replace(/\D/g, "") ?? "";
    const accentInsensitiveContactIds = q
      ? await this.findContactsByAccentInsensitiveText(current.tenantId, q)
      : [];
    const where: Prisma.ContactWhereInput = await foldedSearchWhere(
      this.prisma,
      "Contact",
      { tenantId: current.tenantId },
      {
        tenantId: current.tenantId,
        archivedAt: null,
        active: true,
        NOT: { normalizedPhone: { startsWith: "group:" } },
        ...(q
          ? {
              OR: [
                { id: { in: accentInsensitiveContactIds } },
                { name: { contains: q, mode: "insensitive" } },
                { phone: { contains: q, mode: "insensitive" } },
                ...(digits ? [{ normalizedPhone: { contains: digits } }] : []),
              ],
            }
          : {}),
      },
    );
    const priorityInstance = query.priorityInstance?.trim();
    const [items, total, instance] = await this.prisma.$transaction([
      this.prisma.contact.findMany({
        where,
        select: {
          id: true,
          name: true,
          phone: true,
          normalizedPhone: true,
          avatarUrl: true,
          instance: true,
          instanceIds: true,
        },
        orderBy: { name: "asc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.contact.count({ where }),
      this.prisma.messagingConnection.findFirst({
        where: {
          tenantId: current.tenantId,
          archivedAt: null,
          status: { in: ["CONNECTED", "DISCONNECTED"] },
          OR: priorityInstance
            ? [
                { id: priorityInstance },
                { externalReference: priorityInstance },
                { name: priorityInstance },
              ]
            : [{ id: "__no-priority-instance__" }],
        },
        select: { id: true, name: true, ownerPhoneNormalized: true },
      }),
    ]);
    return {
      ...paginated(
        items.map((contact) => ({
          id: contact.id,
          nome: contact.name,
          telefone: contact.phone,
          normalizedPhone: contact.normalizedPhone,
          avatar_url: contact.avatarUrl,
          active: true,
          instancia: contact.instance,
          instanceIds: contact.instanceIds.length
            ? contact.instanceIds
            : contact.instance
              ? [contact.instance]
              : [],
        })),
        total,
        page,
        pageSize,
      ),
      instance: instance
        ? {
            id: instance.id,
            name: instance.name,
            ownerPhone: instance.ownerPhoneNormalized,
          }
        : null,
    };
  }

  async bulkUpdateContacts(dto: BulkUpdateContactsDto, current: AuthenticatedUser) {
    this.assertCanWriteContactAdditionalFields(dto.customFields, current);
    const allFiltered = dto.allFiltered === true;
    const contactIds = Array.from(new Set(dto.contactIds ?? []));
    if (!allFiltered && !contactIds.length)
      throw new BadRequestException("Selecione ao menos um contato.");

    const contactWhere = allFiltered
      ? await this.configuredContactListWhere(dto.filters ?? {}, current)
      : {
          tenantId: current.tenantId,
          id: { in: contactIds },
          archivedAt: null,
          NOT: { normalizedPhone: { startsWith: "group:" } },
        };
    const total = await this.prisma.contact.count({ where: contactWhere });
    if (!total) throw new BadRequestException("Selecione ao menos um contato.");
    if (!allFiltered && total !== contactIds.length)
      throw new BadRequestException("Alguns contatos não foram encontrados.");

    const targetContactIds =
      allFiltered && (dto.customFields !== undefined || dto.tagIds !== undefined)
        ? (
            await this.prisma.contact.findMany({
              where: contactWhere,
              select: { id: true },
            })
          ).map((contact) => contact.id)
        : contactIds;

    if (dto.delete) {
      await this.prisma.contact.updateMany({
        where: contactWhere,
        data: { archivedAt: new Date() },
      });
      return { updated: total, deleted: true };
    }

    const links = await this.resolveContactLinks(dto, current.tenantId);
    await this.prisma.$transaction(async (tx) => {
      await tx.contact.updateMany({
        where: contactWhere,
        data: {
          customerId: dto.customerId === undefined ? undefined : links.customerId,
          customerBranchId: dto.customerId === undefined ? undefined : null,
          customerDepartmentId:
            dto.customerId !== undefined || dto.customerDepartmentId !== undefined
              ? links.customerDepartmentId
              : undefined,
          customerAccessProfile: dto.customerId === undefined ? undefined : null,
          contactDepartmentId:
            dto.contactDepartmentId === undefined ? undefined : links.contactDepartmentId,
          contactProfileId: dto.contactProfileId === undefined ? undefined : links.contactProfileId,
          departmentName: dto.contactDepartmentId === undefined ? undefined : links.departmentName,
          email: normalizeEmailUpdate(dto.email),
          instance: dto.instanceIds === undefined ? undefined : links.instance,
          instanceIds: dto.instanceIds === undefined ? undefined : links.instanceIds,
        },
      });

      if (dto.customFields !== undefined) {
        for (const contactId of targetContactIds) {
          await this.saveProvidedContactCustomFields(
            tx,
            current.tenantId,
            contactId,
            dto.customFields,
          );
        }
      }

      if (dto.tagIds !== undefined) {
        await tx.contactTag.deleteMany({
          where: { tenantId: current.tenantId, contactId: { in: targetContactIds } },
        });
        if (links.tagIds.length) {
          await tx.contactTag.createMany({
            data: targetContactIds.flatMap((contactId) =>
              links.tagIds.map((tagId) => ({ tenantId: current.tenantId, contactId, tagId })),
            ),
          });
        }
      }
    });

    return { updated: total, deleted: false };
  }

  async importContactsFromAgenda(dto: ImportContactsFromAgendaDto, current: AuthenticatedUser) {
    await this.entitlements.assertTenantOperational(current.tenantId);
    const preview = await this.buildAgendaImportPreview(current.tenantId, dto.connectionId);
    const selectedPhones = new Set(dto.selectedPhones ?? []);
    const selectedIgnoredItems = new Map(
      preview.ignoredItems
        .filter(
          (item) =>
            item.importable && item.normalizedPhone && selectedPhones.has(item.normalizedPhone),
        )
        .map((item) => [item.normalizedPhone as string, item]),
    );
    const activeRegisteredItems = preview.ignoredItems.filter(
      (item) =>
        item.normalizedPhone &&
        ["Contato já cadastrado ativo", "Contato já cadastrado ativo"].includes(item.reason),
    );
    const candidates = [
      ...preview.items.filter((item) => selectedPhones.has(item.normalizedPhone)),
      ...Array.from(selectedIgnoredItems.values()).map((item) => ({
        id: item.normalizedPhone as string,
        name: item.name,
        phone: item.normalizedPhone as string,
        normalizedPhone: item.normalizedPhone as string,
        avatarUrl: null,
      })),
    ];
    const instanceUpdatePhones = new Set(
      activeRegisteredItems
        .map((item) => item.normalizedPhone)
        .filter((phone): phone is string => Boolean(phone)),
    );

    if (!candidates.length && !instanceUpdatePhones.size) {
      throw new BadRequestException("Selecione ao menos um contato para importar.");
    }

    let imported = 0;
    let skipped = 0;
    let limitReached = 0;
    let failed = 0;
    let unchanged = 0;
    const importedContacts: Array<{
      id: string;
      tenantId: string;
      name: string;
      phone: string;
      normalizedPhone: string;
      avatarUrl: string | null;
      instance: string | null;
      instanceIds: string[];
    }> = [];

    for (const normalizedPhone of instanceUpdatePhones) {
      try {
        const existing = await this.prisma.contact.findFirst({
          where: {
            tenantId: current.tenantId,
            archivedAt: null,
            normalizedPhone: { in: contactPhoneDuplicateCandidates(normalizedPhone) },
          },
          select: agendaImportedContactSelect,
        });
        if (!existing) {
          skipped += 1;
          continue;
        }
        if (existing.instanceIds.includes(preview.connection.id)) {
          unchanged += 1;
          continue;
        }
        const nextInstanceIds = [...new Set([...existing.instanceIds, preview.connection.id])];
        const contact = await this.prisma.contact.update({
          where: { tenantId_id: { tenantId: current.tenantId, id: existing.id } },
          data: {
            instance: existing.instance ?? preview.connection.id,
            instanceIds: nextInstanceIds,
          },
          select: agendaImportedContactSelect,
        });
        importedContacts.push(contact);
        imported += 1;
      } catch (error) {
        skipped += 1;
        if (isContactImportLimitError(error)) limitReached += 1;
        else failed += 1;
      }
    }

    for (const item of candidates) {
      try {
        const existing = await this.prisma.contact.findFirst({
          where: {
            tenantId: current.tenantId,
            normalizedPhone: { in: contactPhoneDuplicateCandidates(item.normalizedPhone) },
          },
          select: { id: true, archivedAt: true, instance: true, instanceIds: true },
        });
        if (existing?.archivedAt === null) {
          if (!existing.instanceIds.includes(preview.connection.id)) {
            const nextInstanceIds = [...new Set([...existing.instanceIds, preview.connection.id])];
            const contact = await this.prisma.contact.update({
              where: { tenantId_id: { tenantId: current.tenantId, id: existing.id } },
              data: {
                instance: existing.instance ?? preview.connection.id,
                instanceIds: nextInstanceIds,
              },
              select: agendaImportedContactSelect,
            });
            importedContacts.push(contact);
            imported += 1;
          } else {
            unchanged += 1;
          }
          continue;
        }
        await this.entitlements.assertWithinLimit(
          current.tenantId,
          "maxContacts",
          await this.prisma.contact.count({
            where: { tenantId: current.tenantId, archivedAt: null },
          }),
        );
        if (existing?.archivedAt) {
          const contact = await this.prisma.contact.update({
            where: { tenantId_id: { tenantId: current.tenantId, id: existing.id } },
            data: {
              name: item.name,
              phone: item.phone,
              normalizedPhone: item.normalizedPhone,
              avatarUrl: null,
              instance: preview.connection.id,
              instanceIds: [preview.connection.id],
              archivedAt: null,
            },
            select: agendaImportedContactSelect,
          });
          importedContacts.push(contact);
        } else {
          const contact = await this.prisma.contact.create({
            data: {
              tenantId: current.tenantId,
              name: item.name,
              phone: item.phone,
              normalizedPhone: item.normalizedPhone,
              avatarUrl: null,
              instance: preview.connection.id,
              instanceIds: [preview.connection.id],
            },
            select: agendaImportedContactSelect,
          });
          importedContacts.push(contact);
        }
        imported += 1;
      } catch (error) {
        skipped += 1;
        if (isContactImportLimitError(error)) limitReached += 1;
        else failed += 1;
      }
    }

    await this.profilePictures.enqueueMissing({
      tenantId: current.tenantId,
      contacts: importedContacts,
    });
    return {
      total: candidates.length + instanceUpdatePhones.size,
      imported,
      limitReached,
      failed,
      unchanged,
      skipped: Math.max(preview.skipped - activeRegisteredItems.length, 0) + skipped,
    };
  }

  async previewContactsFromAgenda(dto: ImportContactsFromAgendaDto, current: AuthenticatedUser) {
    await this.entitlements.assertTenantOperational(current.tenantId);
    const preview = await this.buildAgendaImportPreview(current.tenantId, dto.connectionId);
    const [entitlements, active] = await Promise.all([
      this.entitlements.getEntitlements(current.tenantId),
      this.prisma.contact.count({ where: { tenantId: current.tenantId, archivedAt: null } }),
    ]);
    const configuredLimit = entitlements.limits.maxContacts;
    const limit = Number.isFinite(configuredLimit) && configuredLimit >= 0 ? configuredLimit : null;
    return {
      capacity: { limit, active, available: limit === null ? null : Math.max(limit - active, 0) },
      total: preview.total,
      skipped: preview.skipped,
      items: preview.items,
      ignoredItems: preview.ignoredItems,
    };
  }

  async createContact(dto: CreateContactDto, current: AuthenticatedUser) {
    this.assertCanWriteContactAdditionalFields(dto.customFields, current);
    await this.entitlements.assertTenantOperational(current.tenantId);
    if (!dto.linkExistingToCustomer) {
      await this.entitlements.assertWithinLimit(
        current.tenantId,
        "maxContacts",
        await this.prisma.contact.count({
          where: { tenantId: current.tenantId, archivedAt: null },
        }),
      );
    }
    const contactName = await normalizeRegistrationText(
      this.prisma,
      current.tenantId,
      "contacts",
      dto.name,
    );
    const links = await this.resolveContactLinks(dto, current.tenantId);
    const normalizedPhone = groupContactIdentityFromPhone(dto.phone) ?? normalizePhone(dto.phone);
    const phoneCandidates = contactPhoneDuplicateCandidates(dto.phone);
    const existing = await this.prisma.contact.findFirst({
      where: { tenantId: current.tenantId, normalizedPhone: { in: phoneCandidates } },
      include: contactInclude,
    });
    if (existing?.archivedAt === null) {
      if (dto.linkExistingToCustomer && links.customerId) {
        if (!current.permissions?.includes("contacts.update")) {
          throw new ForbiddenException("Permissão insuficiente para vincular o contato existente.");
        }
        const requiresCustomerTransfer = Boolean(
          existing.customerId && existing.customerId !== links.customerId,
        );
        if (
          requiresCustomerTransfer &&
          (!dto.confirmCustomerTransfer || dto.expectedCustomerId !== existing.customerId)
        ) {
          await this.throwContactCustomerTransferRequired(
            existing,
            links.customerId,
            current.tenantId,
          );
        }
        const linked = await this.prisma.contact.updateMany({
          where: {
            id: existing.id,
            tenantId: current.tenantId,
            archivedAt: null,
            customerId: existing.customerId,
          },
          data: {
            customerId: links.customerId,
            customerBranchId: links.customerBranchId,
            customerDepartmentId: links.customerDepartmentId,
            customerAccessProfile: dto.customerAccessProfile ?? null,
            active: dto.active,
          },
        });
        if (linked.count !== 1) {
          throw new ConflictException({
            code: "CONTACT_CUSTOMER_LINK_CHANGED",
            message: "O vínculo deste contato foi alterado. Revise os dados e tente novamente.",
          });
        }
        const contact = await this.prisma.contact.findFirstOrThrow({
          where: { id: existing.id, tenantId: current.tenantId, archivedAt: null },
          include: contactInclude,
        });
        await this.realtime.publishContactUpdated({
          tenantId: current.tenantId,
          contactId: contact.id,
        });
        return this.serializeContact(contact, {
          lifecycle: "linked",
          additionalFieldsViewer: current,
        });
      }
      if (links.instanceIds.length) {
        const nextInstanceIds = [...new Set([...existing.instanceIds, ...links.instanceIds])];
        const shouldUpdateInstances = nextInstanceIds.length !== existing.instanceIds.length;
        if (shouldUpdateInstances) {
          const contact = await this.prisma.contact.update({
            where: { tenantId_id: { tenantId: current.tenantId, id: existing.id } },
            data: {
              instance: existing.instance ?? links.instance,
              instanceIds: nextInstanceIds,
            },
            include: contactInclude,
          });
          return this.serializeContact(contact, {
            additionalFieldsViewer: current,
          });
        }
      }
      throw new ConflictException({
        code: "CONTACT_ALREADY_EXISTS",
        message: "Já existe um contato ativo com este telefone.",
      });
    }
    if (dto.linkExistingToCustomer) {
      await this.entitlements.assertWithinLimit(
        current.tenantId,
        "maxContacts",
        await this.prisma.contact.count({
          where: { tenantId: current.tenantId, archivedAt: null },
        }),
      );
    }
    if (existing?.archivedAt) {
      const contact = await this.prisma.$transaction(async (tx) => {
        await tx.contactTag.deleteMany({
          where: { contactId: existing.id, tenantId: current.tenantId },
        });
        if (links.tagIds.length) {
          await tx.contactTag.createMany({
            data: links.tagIds.map((tagId) => ({
              tenantId: current.tenantId,
              contactId: existing.id,
              tagId,
            })),
          });
        }
        await this.saveContactCustomFields(tx, current.tenantId, existing.id, dto.customFields);
        return tx.contact.update({
          where: { tenantId_id: { tenantId: current.tenantId, id: existing.id } },
          data: {
            name: contactName,
            phone: dto.phone.trim(),
            normalizedPhone,
            email: normalizeNullableEmail(dto.email),
            avatarUrl: cleanNullable(dto.avatarUrl),
            customerId: links.customerId,
            customerBranchId: links.customerBranchId,
            customerDepartmentId: links.customerDepartmentId,
            customerAccessProfile: dto.customerAccessProfile ?? null,
            departmentId: links.departmentId,
            contactDepartmentId: links.contactDepartmentId,
            contactProfileId: links.contactProfileId,
            departmentName: links.departmentName,
            companyRole: dto.companyRole ?? null,
            instance: links.instance,
            instanceIds: links.instanceIds,
            active: dto.active ?? true,
            archivedAt: null,
          },
          include: contactInclude,
        });
      });
      return this.serializeContact(contact, {
        lifecycle: "restored",
        additionalFieldsViewer: current,
      });
    }
    try {
      const contact = await this.prisma.$transaction(async (tx) => {
        const created = await tx.contact.create({
          data: {
            tenantId: current.tenantId,
            name: contactName,
            phone: dto.phone.trim(),
            normalizedPhone,
            email: normalizeNullableEmail(dto.email),
            avatarUrl: cleanNullable(dto.avatarUrl),
            customerId: links.customerId,
            customerBranchId: links.customerBranchId,
            customerDepartmentId: links.customerDepartmentId,
            customerAccessProfile: dto.customerAccessProfile ?? null,
            departmentId: links.departmentId,
            contactDepartmentId: links.contactDepartmentId,
            contactProfileId: links.contactProfileId,
            departmentName: links.departmentName,
            companyRole: dto.companyRole ?? null,
            instance: links.instance,
            instanceIds: links.instanceIds,
            active: dto.active ?? true,
            tags: links.tagIds.length
              ? {
                  createMany: {
                    data: links.tagIds.map((tagId) => ({ tenantId: current.tenantId, tagId })),
                  },
                }
              : undefined,
          },
          include: contactInclude,
        });
        await this.saveContactCustomFields(tx, current.tenantId, created.id, dto.customFields);
        return tx.contact.findUniqueOrThrow({ where: { id: created.id }, include: contactInclude });
      });
      return this.serializeContact(contact, {
        lifecycle: "created",
        additionalFieldsViewer: current,
      });
    } catch (error) {
      handlePrismaError(error);
    }
  }

  async updateContact(id: string, dto: UpdateContactDto, current: AuthenticatedUser) {
    this.assertCanWriteContactAdditionalFields(dto.customFields, current);
    const currentContact = await this.findContactOrThrow(id, current.tenantId);
    const nextEmail = normalizeEmailUpdate(dto.email);
    const currentEmail = currentContact.email?.toLowerCase().trim() ?? null;
    if (dto.email !== undefined && nextEmail !== currentEmail) {
      const protectedPortalAccess = await this.prisma.customerPortalAccess.findFirst({
        where: {
          tenantId: current.tenantId,
          contactId: id,
          OR: [{ active: true }, { invitations: { some: { status: "PENDING" } } }],
        },
        select: { id: true },
      });
      if (protectedPortalAccess) {
        throw new ConflictException({
          code: "CONTACT_EMAIL_PORTAL_ACCESS_ACTIVE",
          message: "Revogue o acesso ao Portal do Cliente antes de alterar o e-mail deste contato.",
        });
      }
    }
    const contactName = dto.name
      ? await normalizeRegistrationText(this.prisma, current.tenantId, "contacts", dto.name)
      : undefined;
    if (
      dto.customerId !== undefined &&
      dto.customerId !== currentContact.customerId &&
      !current.permissions?.includes("contacts.update")
    ) {
      throw new ForbiddenException("Permissão insuficiente para alterar o cliente vinculado.");
    }
    const currentGroupIdentity = currentContact.normalizedPhone.startsWith("group:")
      ? currentContact.normalizedPhone
      : null;
    if (dto.phone) {
      const phoneCandidates = currentGroupIdentity
        ? [currentGroupIdentity]
        : contactPhoneDuplicateCandidates(dto.phone);
      const duplicate = await this.prisma.contact.findFirst({
        where: {
          tenantId: current.tenantId,
          normalizedPhone: { in: phoneCandidates },
          archivedAt: null,
          id: { not: id },
        },
        select: { id: true },
      });
      if (duplicate) {
        throw new ConflictException({
          code: "CONTACT_PHONE_ALREADY_EXISTS",
          message: "Já existe um contato ativo com este WhatsApp.",
        });
      }
    }
    const links = await this.resolveContactLinks(dto, current.tenantId, currentContact.customerId);
    const customerChanged =
      dto.customerId !== undefined && dto.customerId !== currentContact.customerId;
    try {
      const contact = await this.prisma.$transaction(async (tx) => {
        if (dto.routing)
          await tx.$queryRaw(
            Prisma.sql`SELECT id FROM tenants WHERE id=${current.tenantId} FOR SHARE`,
          );
        if (dto.active === false && currentContact.active) {
          await deactivateContactPortalAccess(
            tx,
            current.tenantId,
            id,
            currentContact.portalMembershipId,
          );
        }
        if (dto.tagIds) {
          await tx.contactTag.deleteMany({ where: { contactId: id, tenantId: current.tenantId } });
          if (links.tagIds.length) {
            await tx.contactTag.createMany({
              data: links.tagIds.map((tagId) => ({
                tenantId: current.tenantId,
                contactId: id,
                tagId,
              })),
            });
          }
        }
        if (dto.customFields !== undefined) {
          await this.saveProvidedContactCustomFields(tx, current.tenantId, id, dto.customFields);
        }
        const updated = await tx.contact.update({
          where: { id },
          data: {
            name: contactName,
            phone:
              dto.phone === undefined
                ? undefined
                : currentGroupIdentity
                  ? currentContact.phone
                  : dto.phone.trim(),
            normalizedPhone:
              dto.phone === undefined
                ? undefined
                : currentGroupIdentity
                  ? currentGroupIdentity
                  : (groupContactIdentityFromPhone(dto.phone) ?? normalizePhone(dto.phone)),
            email: nextEmail,
            avatarUrl: nullableUpdate(dto.avatarUrl),
            customerId: dto.customerId === undefined ? undefined : links.customerId,
            customerBranchId: customerChanged
              ? links.customerBranchId
              : dto.customerBranchId === undefined
                ? undefined
                : links.customerBranchId,
            customerDepartmentId: customerChanged
              ? links.customerDepartmentId
              : dto.customerDepartmentId === undefined
                ? undefined
                : links.customerDepartmentId,
            customerAccessProfile: customerChanged
              ? (dto.customerAccessProfile ?? null)
              : dto.customerAccessProfile === undefined
                ? undefined
                : dto.customerAccessProfile,
            departmentId: dto.departmentId === undefined ? undefined : links.departmentId,
            contactDepartmentId:
              dto.contactDepartmentId === undefined ? undefined : links.contactDepartmentId,
            contactProfileId:
              dto.contactProfileId === undefined ? undefined : links.contactProfileId,
            departmentName:
              dto.contactDepartmentId === undefined ? undefined : links.departmentName,
            companyRole: dto.companyRole === undefined ? undefined : dto.companyRole,
            instance:
              dto.instanceIds === undefined && dto.instance === undefined
                ? undefined
                : links.instance,
            instanceIds: dto.instanceIds === undefined ? undefined : links.instanceIds,
            active: dto.active,
            portalAccessActive: dto.active === false ? false : undefined,
          },
          include: contactInclude,
        });
        if (dto.routing) {
          await this.entitlements.assertFeature(current.tenantId, "chat");
          await saveContactRoutingConfiguration(
            tx,
            current.tenantId,
            id,
            current.membershipId,
            dto.routing,
          );
        }
        return updated;
      });
      await this.realtime.publishContactUpdated({
        tenantId: current.tenantId,
        contactId: contact.id,
      });
      return this.serializeContact(contact, {
        additionalFieldsViewer: current,
      });
    } catch (error) {
      handlePrismaError(error);
    }
  }

  async updateContactCustomer(
    id: string,
    dto: { customerId?: string | null },
    current: AuthenticatedUser,
  ) {
    const existing = await this.findContactOrThrow(id, current.tenantId);
    let customerId: string | null = null;
    if (dto.customerId) {
      const customer = await this.prisma.customer.findFirst({
        where: { id: dto.customerId, tenantId: current.tenantId, archivedAt: null },
        select: { id: true },
      });
      if (!customer) throw new BadRequestException("Cliente inexistente para esta organização.");
      customerId = customer.id;
    }
    const customerChanged = existing.customerId !== customerId;
    const contact = await this.prisma.contact.update({
      where: { tenantId_id: { tenantId: current.tenantId, id } },
      data: {
        customerId,
        customerBranchId: customerChanged ? null : undefined,
        customerDepartmentId: customerChanged ? null : undefined,
        customerAccessProfile: customerChanged ? null : undefined,
      },
      include: contactInclude,
    });
    const serialized = this.serializeContact(contact, {
      additionalFieldsViewer: current,
    });
    await this.realtime.publishContactUpdated({
      tenantId: current.tenantId,
      contactId: contact.id,
    });
    return serialized;
  }

  contactDeletionImpact(id: string, current: AuthenticatedUser) {
    return this.conversationPurge.contactImpact(id, current.tenantId);
  }

  deleteContact(id: string, dto: ConfirmDeletionDto, current: AuthenticatedUser) {
    return this.conversationPurge.purgeContact(id, dto.snapshotToken, current.tenantId);
  }

  async listTags(current: AuthenticatedUser) {
    const tags = await this.prisma.tag.findMany({
      where: { tenantId: current.tenantId, archivedAt: null },
      orderBy: { name: "asc" },
      include: {
        contacts: {
          where: { contact: { archivedAt: null } },
          include: { contact: { select: { id: true, customerId: true } } },
        },
      },
    });
    return Promise.all(
      tags.map(async (tag) => {
        const contactIds = tag.contacts.map((item) => item.contactId);
        const conversationCount = contactIds.length
          ? await this.prisma.conversation.count({
              where: {
                tenantId: current.tenantId,
                archivedAt: null,
                contactId: { in: contactIds },
              },
            })
          : 0;
        const customerCount = new Set(
          tag.contacts.map((item) => item.contact.customerId).filter(Boolean),
        ).size;
        return this.serializeTag(tag, { conversationCount, customerCount });
      }),
    );
  }

  private async findCustomerOrThrow(id: string, tenantId: string) {
    return this.customerRegistry.findCustomerOrThrow(id, tenantId);
  }

  private serializeContact(
    contact: Prisma.ContactGetPayload<{ include: typeof contactInclude }>,
    meta?: {
      lifecycle?: "created" | "restored" | "linked";
      additionalFieldsViewer?: Pick<AuthenticatedUser, "roleKey" | "permissions">;
    },
  ) {
    return this.contactReads.serializeContact(contact, meta);
  }

  private async configuredContactListWhere(
    query: Partial<ListContactsQueryDto>,
    current: AuthenticatedUser,
  ): Promise<Prisma.ContactWhereInput> {
    if (query.status !== undefined && !["all", "active", "inactive"].includes(query.status))
      throw new BadRequestException("Situação do contato inválida.");
    const base = await this.buildContactListWhere(query, current.tenantId);
    if (
      query.contactFilters &&
      (typeof query.contactFilters !== "string" || query.contactFilters.length > 16384)
    )
      throw new BadRequestException("Filtros de contato inválidos.");
    const entries = parseContactListFilters(query.contactFilters);
    if (!entries.length) return base;
    const extra = await authorizedContactPredicate(this.prisma, current, entries);
    return { AND: [base, extra] };
  }

  private async buildContactListWhere(
    query: Partial<ListContactsQueryDto>,
    tenantId: string,
  ): Promise<Prisma.ContactWhereInput> {
    const q = query.q?.trim();
    const qDigits = q?.replace(/\D/g, "") ?? "";
    const accentInsensitiveContactIds = q
      ? await this.findContactsByAccentInsensitiveText(tenantId, q)
      : [];
    const instanceKeys = query.instance
      ? await this.resolveInstanceFilterKeys(query.instance, tenantId)
      : [];
    const filterWithoutCustomer = query.customerId === EMPTY_CONTACT_FILTER_VALUE;
    const canonicalDepartmentFilter = query.customerDepartmentId;
    const filterWithoutCanonicalDepartment =
      canonicalDepartmentFilter === EMPTY_CONTACT_FILTER_VALUE;
    const filterWithoutLegacyDepartment = query.department === EMPTY_CONTACT_FILTER_VALUE;
    const filterWithoutTags = query.tagId === EMPTY_CONTACT_FILTER_VALUE;

    return await foldedSearchWhere(
      this.prisma,
      "Contact",
      { tenantId },
      {
        tenantId,
        archivedAt: null,
        NOT: { normalizedPhone: { startsWith: "group:" } },
        ...(query.status && query.status !== "all" ? { active: query.status === "active" } : {}),
        ...(query.linked === "linked" ? { customerId: { not: null } } : {}),
        ...(query.linked === "unlinked" ? { customerId: null } : {}),
        ...(filterWithoutCustomer
          ? { customerId: null }
          : query.customerId
            ? { customerId: query.customerId }
            : {}),
        ...(query.instance
          ? {
              AND: [
                {
                  OR: [
                    { instance: { in: instanceKeys } },
                    { instanceIds: { hasSome: instanceKeys } },
                  ],
                },
              ],
            }
          : {}),
        ...(filterWithoutCanonicalDepartment
          ? { customerDepartmentId: null }
          : canonicalDepartmentFilter
            ? { customerDepartmentId: canonicalDepartmentFilter }
            : filterWithoutLegacyDepartment
              ? { contactDepartmentId: null }
              : query.department
                ? { contactDepartmentId: query.department }
                : {}),
        ...(filterWithoutTags
          ? {
              tags: {
                none: {
                  tenantId,
                  tag: { archivedAt: null },
                },
              },
            }
          : query.tagId
            ? {
                tags: {
                  some: {
                    tenantId,
                    tagId: query.tagId,
                    tag: { archivedAt: null },
                  },
                },
              }
            : {}),
        ...(q
          ? {
              OR: [
                { id: { in: accentInsensitiveContactIds } },
                { name: { contains: q, mode: "insensitive" } },
                { phone: { contains: q, mode: "insensitive" } },
                ...(qDigits
                  ? [{ normalizedPhone: { contains: qDigits, mode: "insensitive" } } as const]
                  : []),
                { email: { contains: q, mode: "insensitive" } },
                { customer: { name: { contains: q, mode: "insensitive" } } },
              ],
            }
          : {}),
      },
    );
  }

  private async resolveInstanceFilterKeys(instance: string, tenantId: string) {
    const value = instance.trim();
    const connection = await this.prisma.messagingConnection.findFirst({
      where: {
        tenantId,
        archivedAt: null,
        OR: [{ id: value }, { externalReference: value }, { name: value }],
      },
      select: { id: true, externalReference: true, name: true },
    });
    return unique(
      [value, connection?.id, connection?.externalReference, connection?.name].filter(
        (item): item is string => Boolean(item),
      ),
    );
  }

  private async findContactsByAccentInsensitiveText(tenantId: string, query: string) {
    const normalizedQuery = normalizeSearchText(query);
    if (!normalizedQuery) return [];
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      SELECT contact.id
      FROM "contacts" AS contact
      LEFT JOIN "customers" AS customer ON customer.id = contact."customerId"
      WHERE contact."tenantId" = ${tenantId}
        AND contact."archivedAt" IS NULL
        AND strpos(
          translate(
            lower(concat_ws(' ', contact.name, contact.email, customer.name)),
            'áàâãäåéèêëíìîïóòôõöúùûüçñýÿ',
            'aaaaaaeeeeiiiiooooouuuucnyy'
          ),
          ${normalizedQuery}
        ) > 0
    `);
    return rows.map((row) => row.id);
  }

  private assertCanWriteContactAdditionalFields(
    values: Record<string, string | number | boolean | null> | undefined,
    current: Pick<AuthenticatedUser, "roleKey" | "permissions">,
  ) {
    if (values !== undefined && !canReadContactAdditionalFields(current)) {
      throw new ForbiddenException(
        "Permissão de Campos Adicionais necessária para alterar estes valores.",
      );
    }
  }

  private async resolveContactLinks(
    dto: {
      customerId?: string | null;
      customerBranchId?: string | null;
      customerDepartmentId?: string | null;
      departmentId?: string | null;
      contactDepartmentId?: string | null;
      contactProfileId?: string | null;
      departmentName?: string | null;
      instance?: string | null;
      instanceIds?: string[];
      tagIds?: string[];
    },
    tenantId: string,
    currentCustomerId?: string | null,
  ) {
    if (dto.customerId) {
      const customer = await this.prisma.customer.findFirst({
        where: { id: dto.customerId, tenantId, archivedAt: null },
      });
      if (!customer) throw new BadRequestException("Cliente inexistente para este tenant.");
    }

    const effectiveCustomerId = dto.customerId === undefined ? currentCustomerId : dto.customerId;
    const customerBranchId = dto.customerBranchId || null;
    if (customerBranchId) {
      if (!effectiveCustomerId) {
        throw new BadRequestException("Selecione o cliente antes de vincular uma filial.");
      }
      const branch = await this.prisma.customerBranch.findFirst({
        where: { id: customerBranchId, tenantId, status: "ACTIVE", archivedAt: null },
        select: { customerId: true },
      });
      if (!branch || (effectiveCustomerId && branch.customerId !== effectiveCustomerId)) {
        throw new BadRequestException("Filial inexistente para este cliente.");
      }
    }
    const customerDepartmentId = dto.customerDepartmentId || null;
    if (customerDepartmentId) {
      if (!effectiveCustomerId) {
        throw new BadRequestException("Selecione o cliente antes de vincular um departamento.");
      }
      const department = await this.prisma.customerDepartment.findFirst({
        where: { id: customerDepartmentId, tenantId, active: true, archivedAt: null },
        select: { customerId: true },
      });
      if (!department || (effectiveCustomerId && department.customerId !== effectiveCustomerId)) {
        throw new BadRequestException("Departamento inexistente para este cliente.");
      }
    }

    if (dto.departmentId) {
      const department = await this.prisma.department.findFirst({
        where: { id: dto.departmentId, tenantId, active: true },
      });
      if (!department) throw new BadRequestException("Departamento inexistente para este tenant.");
    }

    if (dto.contactDepartmentId || dto.departmentName?.trim()) {
      throw new BadRequestException(
        "Selecione uma empresa e use um departamento cadastrado para esse cliente.",
      );
    }

    let contactProfile: Awaited<ReturnType<typeof this.prisma.contactProfile.findFirst>> | null =
      null;
    if (dto.contactProfileId) {
      contactProfile = await this.prisma.contactProfile.findFirst({
        where: { id: dto.contactProfileId, tenantId, archivedAt: null },
      });
      if (!contactProfile)
        throw new BadRequestException("Perfil do contato inexistente para este tenant.");
    }

    const requestedInstances = [
      ...new Set((dto.instanceIds ?? []).map((id) => id.trim()).filter(Boolean)),
    ];
    const fallbackInstance = cleanNullable(dto.instance);
    const instanceKeys = fallbackInstance
      ? [...new Set([...requestedInstances, fallbackInstance])]
      : requestedInstances;
    let instanceIds: string[] = [];
    if (instanceKeys.length) {
      const connections = await this.prisma.messagingConnection.findMany({
        where: {
          tenantId,
          archivedAt: null,
          OR: [{ id: { in: instanceKeys } }, { externalReference: { in: instanceKeys } }],
        },
        select: { id: true, externalReference: true },
      });
      const connectionByKey = new Map<string, string>();
      for (const connection of connections) {
        connectionByKey.set(connection.id, connection.id);
        if (connection.externalReference)
          connectionByKey.set(connection.externalReference, connection.id);
      }
      instanceIds = requestedInstances
        .map((key) => connectionByKey.get(key))
        .filter(Boolean) as string[];
      if (!requestedInstances.length && fallbackInstance) {
        const resolvedFallback = connectionByKey.get(fallbackInstance);
        if (resolvedFallback) instanceIds = [resolvedFallback];
      }
      const missing = instanceKeys.some((key) => !connectionByKey.has(key));
      if (missing) throw new BadRequestException("Instância inexistente para este tenant.");
    }
    const instance = instanceIds[0] ?? fallbackInstance;

    const tagIds = [...new Set(dto.tagIds ?? [])];
    if (tagIds.length) {
      const count = await this.prisma.tag.count({
        where: { tenantId, id: { in: tagIds }, active: true, archivedAt: null },
      });
      if (count !== tagIds.length)
        throw new BadRequestException("Etiqueta inexistente para este tenant.");
    }

    return {
      customerId: dto.customerId || null,
      customerBranchId,
      customerDepartmentId,
      departmentId: dto.departmentId || null,
      contactDepartmentId: dto.contactDepartmentId || null,
      contactProfileId: dto.contactProfileId || null,
      departmentName: cleanNullable(dto.departmentName),
      instance,
      instanceIds: instanceIds.length ? instanceIds : fallbackInstance ? [fallbackInstance] : [],
      tagIds,
    };
  }

  private async saveProvidedContactCustomFields(
    tx: Prisma.TransactionClient,
    tenantId: string,
    contactId: string,
    values: Record<string, string | number | boolean | null>,
  ) {
    const fieldIds = Object.keys(values);
    if (!fieldIds.length) return;
    const fields = await tx.contactCustomField.findMany({
      where: { tenantId, table: "CONTACTS", id: { in: fieldIds }, archivedAt: null },
    });
    if (fields.length !== fieldIds.length) {
      throw new BadRequestException("Alguns campos adicionais não foram encontrados.");
    }
    for (const field of fields) {
      const raw = values[field.id];
      const value = normalizeContactCustomFieldValue(field, raw);
      if (field.required && !value)
        throw new BadRequestException(`Campo obrigatorio: ${field.label}.`);
      if (
        field.type === ContactCustomFieldType.LIST &&
        value &&
        !validContactListValue(field, value)
      ) {
        throw new BadRequestException(`Opcao invalida para ${field.label}.`);
      }
      if (value && isCityContactCustomField(field.mask)) {
        await this.locations.resolveCity(value);
      }
      await tx.contactCustomFieldValue.upsert({
        where: { contactId_fieldId: { contactId, fieldId: field.id } },
        create: { tenantId, contactId, fieldId: field.id, value },
        update: { value },
      });
    }
  }

  private async buildAgendaImportPreview(tenantId: string, connectionId?: string | null) {
    const connection = await this.resolveAgendaImportConnection(tenantId, connectionId);
    const contacts = await this.evolution.findContacts({
      instanceName: connection.externalReference,
      tenantId,
    });
    const byPhone = new Map<
      string,
      {
        id: string;
        name: string;
        phone: string;
        normalizedPhone: string;
        avatarUrl: string | null;
      }
    >();
    let ignoredItems: Array<{
      name: string;
      phone: string;
      normalizedPhone: string | null;
      reason: string;
      importable: boolean;
    }> = [];

    for (const item of contacts) {
      const name = importedEvolutionContactName(item);
      const rawPhone = importedEvolutionContactRawPhone(item);
      try {
        if (item.isGroup) {
          ignoredItems.push({
            name: name ?? "Grupo WhatsApp",
            phone: rawPhone,
            normalizedPhone: null,
            reason: "Grupo WhatsApp",
            importable: false,
          });
          continue;
        }
        const phone = importedEvolutionContactPhone(item);
        if (!phone || !name) {
          ignoredItems.push({
            name: name ?? "",
            phone: phone || rawPhone,
            normalizedPhone: null,
            reason: !phone ? "Telefone indisponivel" : "Nome indisponivel",
            importable: false,
          });
          continue;
        }
        if (groupContactIdentityFromPhone(phone)) {
          ignoredItems.push({
            name,
            phone,
            normalizedPhone: null,
            reason: "Grupo WhatsApp",
            importable: false,
          });
          continue;
        }
        const normalizedPhone = normalizePhone(phone);
        if (item.type === "group_member") {
          ignoredItems.push({
            name,
            phone: normalizedPhone,
            normalizedPhone,
            reason: "Contato de grupo",
            importable: false,
          });
          continue;
        }
        if (byPhone.has(normalizedPhone)) {
          ignoredItems.push({
            name,
            phone: normalizedPhone,
            normalizedPhone,
            reason: "Telefone duplicado na agenda",
            importable: false,
          });
          continue;
        }
        byPhone.set(normalizedPhone, {
          id: normalizedPhone,
          name: name.slice(0, 120),
          phone: normalizedPhone,
          normalizedPhone,
          avatarUrl: null,
        });
      } catch {
        ignoredItems.push({
          name: name ?? "",
          phone: rawPhone,
          normalizedPhone: null,
          reason: "Telefone inválido",
          importable: false,
        });
      }
    }

    const candidates = [...byPhone.values()];
    const importableIgnoredPhones = ignoredItems
      .map((item) => item.normalizedPhone)
      .filter((phone): phone is string => Boolean(phone));
    const duplicateLookupPhones = [
      ...candidates.map((item) => item.normalizedPhone),
      ...importableIgnoredPhones,
    ];
    if (!duplicateLookupPhones.length) {
      return {
        connection,
        total: contacts.length,
        skipped: ignoredItems.length,
        items: [],
        ignoredItems,
      };
    }

    const existingContacts = await this.prisma.contact.findMany({
      where: {
        tenantId,
        normalizedPhone: {
          in: duplicateLookupPhones.flatMap((phone) => contactPhoneDuplicateCandidates(phone)),
        },
      },
      select: { normalizedPhone: true, archivedAt: true },
    });
    const activePhones = new Set(
      existingContacts
        .filter((item) => item.archivedAt === null)
        .map((item) => item.normalizedPhone),
    );
    const items = candidates.filter((item) => !activePhones.has(item.normalizedPhone));
    ignoredItems = ignoredItems.map((item) =>
      item.importable && item.normalizedPhone && activePhones.has(item.normalizedPhone)
        ? { ...item, reason: "Contato já cadastrado ativo", importable: false }
        : item,
    );
    ignoredItems.push(
      ...candidates
        .filter((item) => activePhones.has(item.normalizedPhone))
        .map((item) => ({
          name: item.name,
          phone: item.normalizedPhone,
          normalizedPhone: item.normalizedPhone,
          reason: "Contato já cadastrado ativo",
          importable: false,
        })),
    );

    return {
      connection,
      total: contacts.length,
      skipped: ignoredItems.length,
      items,
      ignoredItems,
    };
  }

  private async throwContactCustomerTransferRequired(
    existing: {
      id: string;
      name: string;
      customerId: string | null;
      customer?: { id: string; name: string } | null;
    },
    targetCustomerId: string,
    tenantId: string,
  ): Promise<never> {
    const targetCustomer = await this.prisma.customer.findFirst({
      where: { id: targetCustomerId, tenantId, archivedAt: null },
      select: { id: true, name: true },
    });
    if (!targetCustomer) {
      throw new BadRequestException("Cliente inexistente para este tenant.");
    }
    throw new ConflictException({
      code: "CONTACT_CUSTOMER_TRANSFER_REQUIRED",
      message: "Este contato já está vinculado a outro cliente.",
      details: {
        contact: { id: existing.id, name: existing.name },
        currentCustomer: existing.customer
          ? { id: existing.customer.id, name: existing.customer.name }
          : { id: existing.customerId, name: "Cliente atual" },
        targetCustomer,
      },
    });
  }

  private async saveContactCustomFields(
    tx: Prisma.TransactionClient,
    tenantId: string,
    contactId: string,
    values?: Record<string, string | number | boolean | null>,
  ) {
    if (values === undefined) return;
    const fields = await tx.contactCustomField.findMany({
      where: { tenantId, table: "CONTACTS", archivedAt: null },
    });
    if (Object.keys(values).some((id) => !fields.some((field) => field.id === id)))
      throw new BadRequestException("Alguns campos adicionais não foram encontrados nesta tabela.");
    for (const field of fields) {
      const raw = values[field.id];
      const value = normalizeContactCustomFieldValue(field, raw);
      if (field.required && !value)
        throw new BadRequestException(`Campo obrigatorio: ${field.label}.`);
      if (
        field.type === ContactCustomFieldType.LIST &&
        value &&
        !validContactListValue(field, value)
      ) {
        throw new BadRequestException(`Opcao invalida para ${field.label}.`);
      }
      if (value && isCityContactCustomField(field.mask)) {
        await this.locations.resolveCity(value);
      }
      await tx.contactCustomFieldValue.upsert({
        where: { contactId_fieldId: { contactId, fieldId: field.id } },
        create: { tenantId, contactId, fieldId: field.id, value },
        update: { value },
      });
    }
  }

  private async findContactOrThrow(id: string, tenantId: string) {
    return this.contactReads.findContactOrThrow(id, tenantId);
  }

  private serializeTag(
    tag: { id: string; name: string; color: string; createdAt?: Date; updatedAt?: Date },
    counts?: { conversationCount?: number; customerCount?: number },
  ) {
    return {
      id: tag.id,
      nome: tag.name,
      cor: tag.color,
      createdAt: tag.createdAt,
      updatedAt: tag.updatedAt,
      conversationCount: counts?.conversationCount,
      customerCount: counts?.customerCount,
    };
  }

  private get customerRegistry() {
    return new CustomerRegistryService(this.prisma, this.locations);
  }

  private get contactReads() {
    return new ContactReadService(this.prisma);
  }

  private async resolveAgendaImportConnection(tenantId: string, connectionId?: string | null) {
    const connectionKey = cleanNullable(connectionId);
    const connections = await this.prisma.messagingConnection.findMany({
      where: {
        tenantId,
        archivedAt: null,
        providerType: MessagingProviderType.EVOLUTION,
        status: MessagingConnectionStatus.CONNECTED,
        externalReference: { not: null },
        ...(connectionKey
          ? {
              OR: [
                { id: connectionKey },
                { externalReference: connectionKey },
                { name: connectionKey },
              ],
            }
          : {}),
      },
      orderBy: { createdAt: "asc" },
      take: connectionKey ? 1 : 2,
      select: { id: true, externalReference: true },
    });

    if (!connections.length) {
      throw new BadRequestException(
        connectionKey
          ? "Instância WhatsApp conectada não encontrada."
          : "Nenhuma instância WhatsApp conectada para importar agenda.",
      );
    }
    if (!connectionKey && connections.length > 1) {
      throw new BadRequestException("Selecione uma instância WhatsApp para importar agenda.");
    }

    const connection = connections[0];
    if (!connection.externalReference) {
      throw new BadRequestException("Instância WhatsApp sem referencia Evolution.");
    }
    return connection as typeof connection & { externalReference: string };
  }
}
export class ImportContactsFromAgendaDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  connectionId?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10000)
  @IsString({ each: true })
  selectedPhones?: string[];
}
export class BulkUpdateContactsDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(1000)
  @IsUUID(undefined, { each: true })
  contactIds?: string[];

  @IsOptional()
  @IsBoolean()
  allFiltered?: boolean;

  @IsOptional()
  @IsObject()
  filters?: Partial<ListContactsQueryDto>;

  @IsOptional()
  @IsUUID()
  customerId?: string | null;

  @IsOptional()
  @IsUUID()
  customerDepartmentId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  contactDepartmentId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  contactProfileId?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsUUID(undefined, { each: true })
  tagIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  instanceIds?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(120)
  email?: string | null;

  @IsOptional()
  @IsObject()
  customFields?: Record<string, string | number | boolean | null>;

  @IsOptional()
  @IsBoolean()
  delete?: boolean;
}
const agendaImportedContactSelect = {
  id: true,
  tenantId: true,
  name: true,
  phone: true,
  normalizedPhone: true,
  avatarUrl: true,
  instance: true,
  instanceIds: true,
} satisfies Prisma.ContactSelect;
const EMPTY_CONTACT_FILTER_VALUE = "__empty__";
export { normalizeContactCustomFieldValue } from "./custom-field-values";

export function contactListOrderBy(
  sortBy: ListContactsQueryDto["sortBy"],
  direction: "asc" | "desc" = "asc",
): Prisma.ContactOrderByWithRelationInput[] {
  if (sortBy === "customer")
    return [{ customer: { name: direction } }, { name: "asc" }, { createdAt: "desc" }];
  if (sortBy === "profile")
    return [{ contactProfile: { name: direction } }, { name: "asc" }, { createdAt: "desc" }];
  if (sortBy && ["phone", "email", "active", "createdAt", "updatedAt"].includes(sortBy))
    return [{ [sortBy]: direction }, { name: "asc" }, { id: "asc" }];
  return [{ name: direction }, { createdAt: "desc" }];
}
export function orderContactIdsByInstance(
  contacts: Array<{
    id: string;
    name: string;
    instance: string | null;
    instanceIds: string[];
    createdAt: Date;
  }>,
  connections: Array<{ id: string; name: string; externalReference: string | null }>,
) {
  const labels = new Map<string, string>();
  for (const connection of connections) {
    labels.set(connection.id, connection.name);
    labels.set(connection.name, connection.name);
    if (connection.externalReference) labels.set(connection.externalReference, connection.name);
  }
  const instanceLabel = (contact: (typeof contacts)[number]) => {
    const candidates = [...contact.instanceIds, contact.instance].filter((value): value is string =>
      Boolean(value),
    );
    return candidates
      .map((candidate) => labels.get(candidate) ?? candidate)
      .sort((left, right) =>
        left.localeCompare(right, "pt-BR", { sensitivity: "base", numeric: true }),
      )[0];
  };
  return [...contacts]
    .sort((left, right) => {
      const leftInstance = instanceLabel(left);
      const rightInstance = instanceLabel(right);
      if (!leftInstance && rightInstance) return 1;
      if (leftInstance && !rightInstance) return -1;
      const instanceOrder = (leftInstance ?? "").localeCompare(rightInstance ?? "", "pt-BR", {
        sensitivity: "base",
        numeric: true,
      });
      return (
        instanceOrder ||
        left.name.localeCompare(right.name, "pt-BR", { sensitivity: "base", numeric: true }) ||
        right.createdAt.getTime() - left.createdAt.getTime()
      );
    })
    .map((contact) => contact.id);
}
function normalizeSearchText(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR")
    .trim();
}
function importedEvolutionContactPhone(item: {
  id?: string | null;
  remoteJid?: string | null;
  number?: string | null;
}) {
  const remoteJid = cleanNullable(item.remoteJid);
  const remoteJidPhone = remoteJid ? phoneFromWhatsappIdentifier(remoteJid) : null;
  if (remoteJidPhone) return remoteJidPhone;
  const id = cleanNullable(item.id);
  const idPhone = id ? phoneFromWhatsappIdentifier(id) : null;
  if (idPhone) return idPhone;
  return phoneFromStandaloneEvolutionNumber(item.number);
}
function importedEvolutionContactRawPhone(item: {
  id?: string | null;
  remoteJid?: string | null;
  number?: string | null;
}) {
  return (
    cleanNullable(item.number) ?? cleanNullable(item.remoteJid) ?? cleanNullable(item.id) ?? ""
  );
}
function importedEvolutionContactName(item: {
  name?: string | null;
  pushName?: string | null;
  verifiedName?: string | null;
  notify?: string | null;
  contactName?: string | null;
  shortName?: string | null;
  displayName?: string | null;
  profileName?: string | null;
}) {
  return (
    cleanNullable(item.name) ??
    cleanNullable(item.pushName) ??
    cleanNullable(item.verifiedName) ??
    cleanNullable(item.notify) ??
    cleanNullable(item.contactName) ??
    cleanNullable(item.shortName) ??
    cleanNullable(item.displayName) ??
    cleanNullable(item.profileName)
  );
}
function phoneFromWhatsappIdentifier(value: string) {
  const lower = value.toLowerCase();
  if (
    lower.includes("@g.us") ||
    lower.includes("broadcast") ||
    lower.includes("status@") ||
    (!lower.includes("@s.whatsapp.net") && !lower.includes("@c.us"))
  ) {
    return null;
  }
  const digits = value.split("@")[0]?.split(":")[0]?.replace(/\D/g, "") ?? "";
  return digits.length >= 10 && digits.length <= 15 && !digits.startsWith("0")
    ? `+${digits}`
    : null;
}
function phoneFromStandaloneEvolutionNumber(value?: string | null) {
  const raw = cleanNullable(value);
  if (!raw) return "";
  if (raw.includes("@")) return phoneFromWhatsappIdentifier(raw) ?? "";
  const digits = raw.replace(/\D/g, "");
  if (raw.startsWith("+")) return raw;
  if (digits.startsWith("0") && (digits.length === 11 || digits.length === 12)) {
    return `+55${digits.slice(1)}`;
  }
  if (digits.startsWith("55") && (digits.length === 12 || digits.length === 13)) {
    return `+${digits}`;
  }
  if (digits.length === 10 || digits.length === 11) {
    return `+55${digits}`;
  }
  if (digits.length > 11 && digits.length <= 15 && !digits.startsWith("0")) {
    return `+${digits}`;
  }
  return "";
}
function handlePrismaError(error: unknown): never {
  if (isPrismaError(error, "P2002")) {
    throw new ConflictException({
      code: "CONTACT_ALREADY_EXISTS",
      message: "Já existe um contato ativo com este telefone.",
    });
  }
  throw error;
}
function isContactImportLimitError(error: unknown) {
  if (!(error instanceof HttpException)) return false;
  const response = error.getResponse();
  return (
    typeof response === "object" &&
    response !== null &&
    "code" in response &&
    response.code === "PLAN_LIMIT_CONTACTS_REACHED"
  );
}
