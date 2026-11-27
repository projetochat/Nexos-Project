import { foldedSearchWhere } from "../common/search-where";
import {
  normalizeContactCustomFieldValue,
  isCityContactCustomField,
  validContactListValue,
} from "./custom-field-values";
import { ContactManagementService } from "./contact-management.service";
import { ContactReadService, contactInclude } from "./contact-read.service";
import { ContactCatalogService } from "./contact-catalog.service";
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
import { CustomerRegistryService, customerInclude } from "./customer-registry.service";
import {
  pagination,
  paginated,
  cleanNullable,
  normalizeNullableEmail,
  nullableUpdate,
  normalizeEmailUpdate,
} from "./registration-values";
export { normalizeNullableEmail } from "./registration-values";
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpException,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  MaxLength,
} from "class-validator";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthenticatedUser } from "../auth/auth.types";
import { canReadContactAdditionalFields } from "../auth/contact-additional-fields-access";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { RequireAnyPermission, RequirePermissions } from "../auth/permissions.decorator";
import { PermissionsGuard } from "../auth/permissions.guard";
import {
  ContactCustomFieldType,
  MessagingConnectionStatus,
  MessagingProviderType,
  Prisma,
} from "../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
import { normalizeRegistrationText } from "../common/registration-case";
import {
  ConfirmDeletionDto,
  type DeletionImpactPreview,
  deletionSnapshot,
} from "../common/deletion-impact";
import {
  isHtmlContactCustomField,
  sanitizeContactCustomFieldHtml,
} from "./contact-custom-field-html";
import { PlanEntitlementService } from "../platform/plan-entitlement.service";
import { RealtimePublisher } from "../realtime/realtime.publisher";
import { ContactProfilePictureSyncService } from "../messaging/contact-profile-picture-sync.service";
import { EvolutionClient } from "../messaging/evolution/evolution.client";
import { CreateContactDto } from "./dto/create-contact.dto";
import { CreateCustomerDto } from "./dto/create-customer.dto";
import { CustomerBranchDto, CustomerDepartmentDto } from "./dto/customer-structure.dto";
import { ListContactsQueryDto } from "./dto/list-contacts-query.dto";
import { ListCustomersQueryDto } from "./dto/list-customers-query.dto";
import { PaginationDto } from "./dto/pagination.dto";
import { UpdateContactDto } from "./dto/update-contact.dto";
import { UpdateCustomerDto } from "./dto/update-customer.dto";
import {
  contactPhoneDuplicateCandidates,
  groupContactIdentityFromPhone,
  normalizePhone,
} from "./phone-normalization";
import {
  contactCustomFieldVariableKey,
  isNativeContactFieldName,
  isNativeMessageVariableKey,
  normalizeContactCustomFieldName,
} from "./contact-custom-field-identity";
import { ConversationPurgeService } from "../conversations/conversation-purge.service";
import { LocationsService } from "../locations/locations.service";

class ImportContactsFromAgendaDto {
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

class BulkUpdateContactsDto {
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

@Controller("crm")
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class CrmController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(RealtimePublisher) private readonly realtime: RealtimePublisher,
    @Inject(PlanEntitlementService) private readonly entitlements: PlanEntitlementService,
    @Inject(ContactProfilePictureSyncService)
    private readonly profilePictures: ContactProfilePictureSyncService,
    @Inject(EvolutionClient) private readonly evolution: EvolutionClient,
    @Inject(ConversationPurgeService) private readonly conversationPurge: ConversationPurgeService,
    @Inject(LocationsService) private readonly locations: LocationsService,
  ) {}

  private get directoryContacts() {
    return new ContactManagementService(
      this.prisma,
      this.realtime,
      this.entitlements,
      this.profilePictures,
      this.evolution,
      this.conversationPurge,
      this.locations,
    );
  }

  private get contactReads() {
    return new ContactReadService(this.prisma);
  }

  private get contactCatalogs() {
    return new ContactCatalogService(this.prisma);
  }

  private get customerRegistry() {
    return new CustomerRegistryService(this.prisma, this.locations);
  }

  @Get("customers")
  @RequirePermissions("contacts.read")
  async listCustomers(
    @Query() query: ListCustomersQueryDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.customerRegistry.listCustomers(query, current);
  }

  @Get("customers/:id")
  @RequirePermissions("contacts.read")
  async findCustomer(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.customerRegistry.findCustomer(id, current);
  }

  @Post("customers")
  @RequirePermissions("contacts.create")
  async createCustomer(@Body() dto: CreateCustomerDto, @CurrentUser() current: AuthenticatedUser) {
    return this.customerRegistry.createCustomer(dto, current);
  }

  @Patch("customers/:id")
  @RequirePermissions("contacts.update")
  async updateCustomer(
    @Param("id") id: string,
    @Body() dto: UpdateCustomerDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.customerRegistry.updateCustomer(id, dto, current);
  }

  @Delete("customers/:id")
  @RequirePermissions("contacts.delete")
  async deleteCustomer(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.customerRegistry.deleteCustomer(id, current);
  }

  @Get("customers/:id/contacts")
  @RequirePermissions("contacts.read")
  async listCustomerContacts(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.directoryContacts.listCustomerContacts(id, current);
  }

  @Get("customers/:id/branches")
  @RequirePermissions("contacts.read")
  async listCustomerBranches(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.customerRegistry.listCustomerBranches(id, current);
  }

  @Post("customers/:id/branches")
  @RequirePermissions("contacts.create")
  async createCustomerBranch(
    @Param("id") id: string,
    @Body() dto: CustomerBranchDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.customerRegistry.createCustomerBranch(id, dto, current);
  }

  @Patch("customers/:id/branches/:branchId")
  @RequirePermissions("contacts.update")
  async updateCustomerBranch(
    @Param("id") id: string,
    @Param("branchId") branchId: string,
    @Body() dto: CustomerBranchDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.customerRegistry.updateCustomerBranch(id, branchId, dto, current);
  }

  @Delete("customers/:id/branches/:branchId")
  @RequirePermissions("contacts.delete")
  async deleteCustomerBranch(
    @Param("id") id: string,
    @Param("branchId") branchId: string,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.customerRegistry.deleteCustomerBranch(id, branchId, current);
  }

  @Get("customers/:id/departments")
  @RequirePermissions("contacts.read")
  async listCustomerDepartments(
    @Param("id") id: string,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.customerRegistry.listCustomerDepartments(id, current);
  }

  @Post("customers/:id/departments")
  @RequirePermissions("contacts.create")
  async createCustomerDepartment(
    @Param("id") id: string,
    @Body() dto: CustomerDepartmentDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.customerRegistry.createCustomerDepartment(id, dto, current);
  }

  @Patch("customers/:id/departments/:departmentId")
  @RequirePermissions("contacts.update")
  async updateCustomerDepartment(
    @Param("id") id: string,
    @Param("departmentId") departmentId: string,
    @Body() dto: CustomerDepartmentDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.customerRegistry.updateCustomerDepartment(id, departmentId, dto, current);
  }

  @Delete("customers/:id/departments/:departmentId")
  @RequirePermissions("contacts.delete")
  async deleteCustomerDepartment(
    @Param("id") id: string,
    @Param("departmentId") departmentId: string,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.customerRegistry.deleteCustomerDepartment(id, departmentId, current);
  }

  @Get("contacts")
  @RequirePermissions("contacts.read")
  async listContacts(
    @Query() query: ListContactsQueryDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.directoryContacts.listContacts(query, current);
  }

  // Keep this endpoint outside `/contacts/:id`: some router builds resolve dynamic
  // contact routes before nested static paths, treating "picker" as a contact id.
  @Get("group-contact-picker")
  @RequireAnyPermission("contacts.read", "groups.create", "groups.update")
  async listContactsForGroupPicker(
    @Query() query: PaginationDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.directoryContacts.listContactsForGroupPicker(query, current);
  }

  @Get("message-contact-picker")
  @RequirePermissions("messages.send")
  async listContactsForMessagePicker(
    @Query() query: ListContactsQueryDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.directoryContacts.listContactsForMessagePicker(query, current);
  }

  @Get("contacts/options")
  @RequirePermissions("contacts.read")
  async contactOptions(@CurrentUser() current: AuthenticatedUser) {
    return this.contactReads.contactOptions(current);
  }

  @Get("contact-custom-fields/creation-access")
  @RequireAnyPermission("settings.manage", "contacts.additional_fields.read")
  customFieldCreationAccess(@CurrentUser() current: AuthenticatedUser) {
    return this.contactCatalogs.customFieldCreationAccess(current);
  }

  @Get("contact-custom-fields")
  @RequireAnyPermission("settings.manage", "contacts.additional_fields.read")
  async listContactCustomFields(
    @CurrentUser() current: AuthenticatedUser,
    @Query("table") table?: "CONTACTS" | "CUSTOMERS" | "ALL",
  ) {
    return this.contactCatalogs.listContactCustomFields(current, table);
  }

  @Post("contact-custom-fields")
  @RequirePermissions("settings.manage")
  async createContactCustomField(
    @Body() dto: ContactCustomFieldDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.contactCatalogs.createContactCustomField(dto, current);
  }

  @Patch("contact-custom-fields/reorder")
  @RequirePermissions("settings.manage")
  async reorderContactCustomFields(
    @Body() dto: ReorderContactCustomFieldsDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.contactCatalogs.reorderContactCustomFields(dto, current);
  }

  @Patch("contact-custom-fields/:id")
  @RequirePermissions("settings.manage")
  async updateContactCustomField(
    @Param("id") id: string,
    @Body() dto: ContactCustomFieldDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.contactCatalogs.updateContactCustomField(id, dto, current);
  }

  @Delete("contact-custom-fields/:id")
  @RequirePermissions("settings.manage")
  async deleteContactCustomField(
    @Param("id") id: string,
    @Body() dto: ConfirmDeletionDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.contactCatalogs.deleteContactCustomField(id, dto, current);
  }

  @Get("contact-custom-fields/:id/deletion-preview")
  @RequirePermissions("settings.manage")
  customFieldDeletionPreview(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.contactCatalogs.customFieldDeletionPreview(id, current);
  }

  private async buildCustomFieldDeletionPreview(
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
    return this.contactCatalogs.buildCustomFieldDeletionPreview(id, tenantId, db);
  }

  @Patch("contacts/bulk")
  @RequirePermissions("contacts.update")
  async bulkUpdateContacts(
    @Body() dto: BulkUpdateContactsDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.directoryContacts.bulkUpdateContacts(dto, current);
  }
  @Get("contacts/:id")
  @RequirePermissions("contacts.read")
  async findContact(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    const contact = await this.findContactOrThrow(id, current.tenantId);
    return this.serializeContact(contact, {
      additionalFieldsViewer: current,
    });
  }

  @Post("contacts/import/agenda")
  @RequirePermissions("contacts.create")
  async importContactsFromAgenda(
    @Body() dto: ImportContactsFromAgendaDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.directoryContacts.importContactsFromAgenda(dto, current);
  }

  @Post("contacts/import/agenda/preview")
  @RequirePermissions("contacts.create")
  async previewContactsFromAgenda(
    @Body() dto: ImportContactsFromAgendaDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.directoryContacts.previewContactsFromAgenda(dto, current);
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

  @Get("contact-departments")
  @RequirePermissions("contacts.read")
  async listContactDepartments(@CurrentUser() current: AuthenticatedUser) {
    return this.contactCatalogs.listContactDepartments(current);
  }

  @Post("contact-departments")
  @RequirePermissions("contacts.create")
  async createContactDepartment(
    @Body() dto: ContactCatalogDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.contactCatalogs.createContactDepartment(dto, current);
  }

  @Patch("contact-departments/:id")
  @RequirePermissions("contacts.update")
  async updateContactDepartment(
    @Param("id") id: string,
    @Body() dto: ContactCatalogDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.contactCatalogs.updateContactDepartment(id, dto, current);
  }

  @Delete("contact-departments/:id")
  @RequirePermissions("contacts.delete")
  async deleteContactDepartment(
    @Param("id") id: string,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.contactCatalogs.deleteContactDepartment(id, current);
  }

  @Get("contact-profiles")
  @RequirePermissions("contacts.read")
  async listContactProfiles(@CurrentUser() current: AuthenticatedUser) {
    return this.contactCatalogs.listContactProfiles(current);
  }

  @Post("contact-profiles")
  @RequirePermissions("contacts.create")
  async createContactProfile(
    @Body() dto: ContactCatalogDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.contactCatalogs.createContactProfile(dto, current);
  }

  @Patch("contact-profiles/:id")
  @RequirePermissions("contacts.update")
  async updateContactProfile(
    @Param("id") id: string,
    @Body() dto: ContactCatalogDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.contactCatalogs.updateContactProfile(id, dto, current);
  }

  @Delete("contact-profiles/:id")
  @RequirePermissions("contacts.delete")
  async deleteContactProfile(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.contactCatalogs.deleteContactProfile(id, current);
  }

  @Post("contacts")
  @RequirePermissions("contacts.create")
  async createContact(@Body() dto: CreateContactDto, @CurrentUser() current: AuthenticatedUser) {
    return this.directoryContacts.createContact(dto, current);
  }

  @Patch("contacts/:id")
  @RequirePermissions("contacts.update")
  async updateContact(
    @Param("id") id: string,
    @Body() dto: UpdateContactDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.directoryContacts.updateContact(id, dto, current);
  }

  @Patch("contacts/:id/customer")
  @RequirePermissions("contacts.update")
  async updateContactCustomer(
    @Param("id") id: string,
    @Body() dto: { customerId?: string | null },
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.directoryContacts.updateContactCustomer(id, dto, current);
  }

  @Get("contacts/:id/deletion-impact")
  @RequirePermissions("contacts.delete")
  contactDeletionImpact(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.directoryContacts.contactDeletionImpact(id, current);
  }

  @Delete("contacts/:id")
  @RequirePermissions("contacts.delete")
  deleteContact(
    @Param("id") id: string,
    @Body() dto: ConfirmDeletionDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.directoryContacts.deleteContact(id, dto, current);
  }

  @Get("tags")
  @RequirePermissions("chat.tags.read")
  async listTags(@CurrentUser() current: AuthenticatedUser) {
    return this.directoryContacts.listTags(current);
  }

  private async findCustomerOrThrow(id: string, tenantId: string) {
    return this.customerRegistry.findCustomerOrThrow(id, tenantId);
  }

  private async assertCustomerNameAvailable(name: string, tenantId: string, ignoreId?: string) {
    return this.customerRegistry.assertCustomerNameAvailable(name, tenantId, ignoreId);
  }

  private async findCustomerBranchOrThrow(customerId: string, branchId: string, tenantId: string) {
    return this.customerRegistry.findCustomerBranchOrThrow(customerId, branchId, tenantId);
  }

  private async findCustomerDepartmentOrThrow(
    customerId: string,
    departmentId: string,
    tenantId: string,
  ) {
    return this.customerRegistry.findCustomerDepartmentOrThrow(customerId, departmentId, tenantId);
  }

  private async assertCustomerManager(
    managerContactId: string | null | undefined,
    customerId: string,
    tenantId: string,
  ) {
    return this.customerRegistry.assertCustomerManager(managerContactId, customerId, tenantId);
  }

  private async findContactOrThrow(id: string, tenantId: string) {
    return this.contactReads.findContactOrThrow(id, tenantId);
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

  private async buildAgendaImportPreview(tenantId: string, connectionId?: string | null) {
    const connection = await this.resolveAgendaImportConnection(tenantId, connectionId);
    const contacts = await this.evolution.findContacts({
      instanceName: connection.externalReference,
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

  private async assertContactCatalog(kind: "department" | "profile", id: string, tenantId: string) {
    return this.contactCatalogs.assertContactCatalog(kind, id, tenantId);
  }

  private async assertContactCatalogNameAvailable(
    kind: "department" | "profile",
    name: string,
    tenantId: string,
    ignoreId?: string,
  ) {
    return this.contactCatalogs.assertContactCatalogNameAvailable(kind, name, tenantId, ignoreId);
  }

  private async assertContactCustomFieldNameAvailable(
    label: string,
    tenantId: string,
    ignoreId?: string,
  ) {
    return this.contactCatalogs.assertContactCustomFieldNameAvailable(label, tenantId, ignoreId);
  }

  private prepareContactCustomField(dto: ContactCustomFieldDto, partial = false) {
    return this.contactCatalogs.prepareContactCustomField(dto, partial);
  }

  private async findContactCustomFieldOrThrow(id: string, tenantId: string) {
    return this.contactCatalogs.findContactCustomFieldOrThrow(id, tenantId);
  }

  private async createContactCustomFieldWithConflictMapping(
    data: Prisma.ContactCustomFieldUncheckedCreateInput,
  ) {
    return this.contactCatalogs.createContactCustomFieldWithConflictMapping(data);
  }

  private rethrowContactCustomFieldUniqueConflict(error: unknown): never | void {
    return this.contactCatalogs.rethrowContactCustomFieldUniqueConflict(error);
  }

  private throwContactCustomFieldConflict(): never {
    return this.contactCatalogs.throwContactCustomFieldConflict();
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

  private serializeContactCustomField(field: {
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
    return this.contactCatalogs.serializeContactCustomField(field);
  }
  private serializeCustomer(
    customer: Prisma.CustomerGetPayload<{ include: typeof customerInclude }>,
  ) {
    return this.customerRegistry.serializeCustomer(customer);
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

  private serializeContactCatalog(item: {
    id: string;
    tenantId: string;
    name: string;
    description: string | null;
    color: string;
    archivedAt?: Date | null;
    createdAt?: Date;
    updatedAt?: Date;
    _count?: { contacts: number };
  }) {
    return this.contactCatalogs.serializeContactCatalog(item);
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
}

export { normalizeContactCustomFieldValue } from "./custom-field-values";

export function contactListOrderBy(
  sortBy: ListContactsQueryDto["sortBy"],
): Prisma.ContactOrderByWithRelationInput[] {
  if (sortBy === "customer") {
    return [{ customer: { name: "asc" } }, { name: "asc" }, { createdAt: "desc" }];
  }
  return [{ name: "asc" }, { createdAt: "desc" }];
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
