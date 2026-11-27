import { foldedSearchWhere } from "../common/search-where";
import { nextCustomerRegistrationNumber } from "../common/registration-sequence";
import {
  canReadContactAdditionalFields,
  projectContactAdditionalFields,
} from "../auth/contact-additional-fields-access";
import {
  normalizeContactCustomFieldValue,
  isCityContactCustomField,
  validContactListValue,
} from "./custom-field-values";
import {
  lockRootClientRegistration,
  refreshRootClientRegistration,
} from "../platform/root-client-registration.participant";
import {
  BadRequestException,
  ForbiddenException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
import type { AuthenticatedUser } from "../auth/auth.types";
import { LocationsService } from "../locations/locations.service";
import { normalizeRegistrationText } from "../common/registration-case";
import type { CreateCustomerDto } from "./dto/create-customer.dto";
import type { UpdateCustomerDto } from "./dto/update-customer.dto";
import type { ListCustomersQueryDto } from "./dto/list-customers-query.dto";
import type { CustomerBranchDto, CustomerDepartmentDto } from "./dto/customer-structure.dto";
import {
  pagination,
  paginated,
  cleanNullable,
  normalizeNullableEmail,
  nullableUpdate,
  normalizeEmailUpdate,
} from "./registration-values";
export const customerInclude = {
  customFieldValues: {
    where: { field: { archivedAt: null, table: "CUSTOMERS" as const } },
    include: { field: true },
  },
  contacts: { where: { archivedAt: null }, select: { id: true } },
  branches: { where: { archivedAt: null }, orderBy: { name: "asc" as const } },
  customerDepartments: {
    where: { archivedAt: null },
    orderBy: { name: "asc" as const },
    include: { managerContact: { select: { id: true, name: true } } },
  },
} satisfies Prisma.CustomerInclude;
/** Customer registry operations shared by the existing API and the passive Directory composition. */
@Injectable()
export class CustomerRegistryService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(LocationsService) private readonly locations: LocationsService,
  ) {}
  async listCustomers(query: ListCustomersQueryDto, current: AuthenticatedUser) {
    const { page, pageSize, skip } = pagination(query);
    const q = query.q?.trim();
    const where: Prisma.CustomerWhereInput = await foldedSearchWhere(
      this.prisma,
      "Customer",
      { tenantId: current.tenantId },
      {
        tenantId: current.tenantId,
        archivedAt: null,
        ...(query.personType ? { personType: query.personType } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(q
          ? {
              OR: [
                { name: { contains: q, mode: "insensitive" } },
                { email: { contains: q, mode: "insensitive" } },
                { phone: { contains: q, mode: "insensitive" } },
                { responsibleContactName: { contains: q, mode: "insensitive" } },
                { document: { contains: q, mode: "insensitive" } },
              ],
            }
          : {}),
      },
    );

    const [items, total] = await this.prisma.$transaction([
      this.prisma.customer.findMany({
        where,
        skip,
        take: pageSize,
        orderBy: [{ name: "asc" }, { createdAt: "desc" }],
        include: customerInclude,
      }),
      this.prisma.customer.count({ where }),
    ]);

    return paginated(
      items.map((customer) => this.serializeCustomer(customer, current)),
      total,
      page,
      pageSize,
    );
  }

  async findCustomer(id: string, current: AuthenticatedUser) {
    const customer = await this.findCustomerOrThrow(id, current.tenantId);
    return this.serializeCustomer(customer, current);
  }

  async createCustomer(dto: CreateCustomerDto, current: AuthenticatedUser) {
    const name = await normalizeRegistrationText(
      this.prisma,
      current.tenantId,
      "contactCompanies",
      dto.name,
    );
    await this.assertCustomerNameAvailable(name, current.tenantId);
    const location = dto.cityId ? await this.locations.resolveCity(dto.cityId) : null;
    this.assertCanWriteCustomFields(dto.customFields, current);
    const customer = await this.prisma.$transaction(async (tx) => {
      const registrationNumber = await nextCustomerRegistrationNumber(tx, current.tenantId);
      const created = await tx.customer.create({
        data: {
          tenantId: current.tenantId,
          ...{ registrationNumber },
          name,
          isCustomer: dto.isCustomer ?? true,
          isSupplier: dto.isSupplier ?? false,
          personType: dto.personType,
          status: dto.status,
          email: normalizeNullableEmail(dto.email),
          phone: cleanNullable(dto.phone),
          notes: cleanNullable(dto.notes),
          responsibleContactName: cleanNullable(dto.responsibleContactName),
          color: dto.color ?? "#3B82F6",
          legalName: cleanNullable(dto.legalName),
          document: cleanNullable(dto.document),
          addressFullEnabled: dto.addressFullEnabled,
          postalCode: cleanNullable(dto.postalCode),
          street: cleanNullable(dto.street),
          addressNumber: cleanNullable(dto.addressNumber),
          addressWithoutNumber: dto.addressWithoutNumber,
          complement: cleanNullable(dto.complement),
          neighborhood: cleanNullable(dto.neighborhood),
          cityId: location?.cityId,
          city: location?.city ?? cleanNullable(dto.city),
          state: location?.state ?? cleanNullable(dto.state)?.toUpperCase(),
          country: location?.country ?? cleanNullable(dto.country),
        },
        include: customerInclude,
      });
      const customFieldValues = await this.saveCustomerCustomFields(
        tx,
        current,
        created.id,
        dto.customFields,
        [],
        true,
      );
      return { ...created, customFieldValues };
    });
    return this.serializeCustomer(customer, current);
  }

  async updateCustomer(id: string, dto: UpdateCustomerDto, current: AuthenticatedUser) {
    await this.findCustomerOrThrow(id, current.tenantId);
    this.assertCanWriteCustomFields(dto.customFields, current);
    const name = dto.name
      ? await normalizeRegistrationText(this.prisma, current.tenantId, "contactCompanies", dto.name)
      : undefined;
    if (name) await this.assertCustomerNameAvailable(name, current.tenantId, id);
    const location =
      typeof dto.cityId === "string" ? await this.locations.resolveCity(dto.cityId) : null;
    const customer = await this.prisma.$transaction(async (tx) => {
      const linked = await lockRootClientRegistration(tx, current.tenantId, id);
      const customer = await tx.customer.update({
        where: { id },
        data: {
          name,
          isCustomer: dto.isCustomer,
          isSupplier: dto.isSupplier,
          personType: dto.personType,
          status: dto.status,
          email: normalizeEmailUpdate(dto.email),
          phone: nullableUpdate(dto.phone),
          notes: nullableUpdate(dto.notes),
          responsibleContactName: nullableUpdate(dto.responsibleContactName),
          color: dto.color,
          legalName: nullableUpdate(dto.legalName),
          document: nullableUpdate(dto.document),
          addressFullEnabled: dto.addressFullEnabled,
          postalCode: nullableUpdate(dto.postalCode),
          street: nullableUpdate(dto.street),
          addressNumber: nullableUpdate(dto.addressNumber),
          addressWithoutNumber: dto.addressWithoutNumber,
          complement: nullableUpdate(dto.complement),
          neighborhood: nullableUpdate(dto.neighborhood),
          cityId: dto.cityId === undefined ? undefined : (location?.cityId ?? null),
          city: location?.city ?? nullableUpdate(dto.city),
          state:
            location?.state ??
            (dto.state === undefined ? undefined : cleanNullable(dto.state)?.toUpperCase()),
          country: location?.country ?? nullableUpdate(dto.country),
        },
        include: customerInclude,
      });
      if (linked) await refreshRootClientRegistration(tx, current.tenantId, id);
      const customFieldValues = await this.saveCustomerCustomFields(
        tx,
        current,
        id,
        dto.customFields,
        customer.customFieldValues ?? [],
        false,
      );
      return { ...customer, customFieldValues };
    });
    return this.serializeCustomer(customer, current);
  }

  async deleteCustomer(id: string, current: AuthenticatedUser) {
    await this.findCustomerOrThrow(id, current.tenantId);
    const customer = await this.prisma.$transaction(async (tx) => {
      if (await lockRootClientRegistration(tx, current.tenantId, id))
        throw new ConflictException(
          "O cliente está vinculado à Central. Preserve o cadastro Geral e gerencie a relação comercial na Central.",
        );
      await tx.contact.updateMany({
        where: { tenantId: current.tenantId, customerId: id, archivedAt: null },
        data: { customerId: null },
      });
      return tx.customer.update({
        where: { id },
        data: { archivedAt: new Date() },
        include: customerInclude,
      });
    });
    return this.serializeCustomer(customer, current);
  }

  async listCustomerBranches(id: string, current: AuthenticatedUser) {
    await this.findCustomerOrThrow(id, current.tenantId);
    return this.prisma.customerBranch.findMany({
      where: { tenantId: current.tenantId, customerId: id, archivedAt: null },
      orderBy: [{ name: "asc" }],
    });
  }

  async createCustomerBranch(id: string, dto: CustomerBranchDto, current: AuthenticatedUser) {
    await this.findCustomerOrThrow(id, current.tenantId);
    const city = dto.city?.trim();
    const state = dto.state?.trim().toUpperCase();
    if (!city || !state) {
      throw new BadRequestException("Informe uma cidade válida para a filial.");
    }
    const archived = await this.prisma.customerBranch.findFirst({
      where: {
        tenantId: current.tenantId,
        customerId: id,
        name: dto.name.trim(),
        archivedAt: { not: null },
      },
      select: { id: true },
    });
    if (archived) {
      return this.prisma.customerBranch.update({
        where: { id: archived.id },
        data: {
          city,
          state,
          status: dto.status ?? "ACTIVE",
          archivedAt: null,
        },
      });
    }
    return this.prisma.customerBranch.create({
      data: {
        tenantId: current.tenantId,
        customerId: id,
        name: dto.name.trim(),
        city,
        state,
        status: dto.status,
      },
    });
  }

  async updateCustomerBranch(
    id: string,
    branchId: string,
    dto: CustomerBranchDto,
    current: AuthenticatedUser,
  ) {
    await this.findCustomerBranchOrThrow(id, branchId, current.tenantId);
    const city = dto.city?.trim();
    const state = dto.state?.trim().toUpperCase();
    if (!city || !state) {
      throw new BadRequestException("Informe uma cidade válida para a filial.");
    }
    return this.prisma.customerBranch.update({
      where: { id: branchId },
      data: {
        name: dto.name.trim(),
        city,
        state,
        status: dto.status,
      },
    });
  }

  async deleteCustomerBranch(id: string, branchId: string, current: AuthenticatedUser) {
    await this.findCustomerBranchOrThrow(id, branchId, current.tenantId);
    return this.prisma.customerBranch.update({
      where: { id: branchId },
      data: { archivedAt: new Date() },
    });
  }

  async listCustomerDepartments(id: string, current: AuthenticatedUser) {
    await this.findCustomerOrThrow(id, current.tenantId);
    return this.prisma.customerDepartment
      .findMany({
        where: { tenantId: current.tenantId, customerId: id, archivedAt: null },
        include: {
          managerContact: { select: { id: true, name: true } },
          _count: { select: { contacts: true } },
        },
        orderBy: [{ name: "asc" }],
      })
      .then((rows) =>
        rows.map(({ _count, ...department }) => ({
          ...department,
          contactCount: _count.contacts,
        })),
      );
  }

  async createCustomerDepartment(
    id: string,
    dto: CustomerDepartmentDto,
    current: AuthenticatedUser,
  ) {
    await this.findCustomerOrThrow(id, current.tenantId);
    await this.assertCustomerManager(dto.managerContactId, id, current.tenantId);
    const name = await normalizeRegistrationText(
      this.prisma,
      current.tenantId,
      "contactDepartments",
      dto.name,
    );
    const archived = await this.prisma.customerDepartment.findFirst({
      where: {
        tenantId: current.tenantId,
        customerId: id,
        name,
        archivedAt: { not: null },
      },
      select: { id: true },
    });
    if (archived) {
      return this.prisma.customerDepartment.update({
        where: { id: archived.id },
        data: {
          name,
          managerContactId: dto.managerContactId ?? null,
          active: dto.active ?? true,
          archivedAt: null,
        },
        include: { managerContact: { select: { id: true, name: true } } },
      });
    }
    return this.prisma.customerDepartment.create({
      data: {
        tenantId: current.tenantId,
        customerId: id,
        name,
        managerContactId: dto.managerContactId ?? null,
        active: dto.active ?? true,
      },
      include: { managerContact: { select: { id: true, name: true } } },
    });
  }

  async updateCustomerDepartment(
    id: string,
    departmentId: string,
    dto: CustomerDepartmentDto,
    current: AuthenticatedUser,
  ) {
    await this.findCustomerDepartmentOrThrow(id, departmentId, current.tenantId);
    await this.assertCustomerManager(dto.managerContactId, id, current.tenantId);
    const name = await normalizeRegistrationText(
      this.prisma,
      current.tenantId,
      "contactDepartments",
      dto.name,
    );
    return this.prisma.customerDepartment.update({
      where: { id: departmentId },
      data: {
        name,
        managerContactId: dto.managerContactId === undefined ? undefined : dto.managerContactId,
        active: dto.active,
      },
      include: { managerContact: { select: { id: true, name: true } } },
    });
  }

  async deleteCustomerDepartment(id: string, departmentId: string, current: AuthenticatedUser) {
    await this.findCustomerDepartmentOrThrow(id, departmentId, current.tenantId);
    return this.prisma.$transaction(async (tx) => {
      await tx.contact.updateMany({
        where: { tenantId: current.tenantId, customerDepartmentId: departmentId },
        data: { customerDepartmentId: null },
      });
      return tx.customerDepartment.update({
        where: { id: departmentId },
        data: { archivedAt: new Date() },
      });
    });
  }

  async findCustomerOrThrow(id: string, tenantId: string) {
    const customer = await this.prisma.customer.findFirst({
      where: { id, tenantId, archivedAt: null },
      include: customerInclude,
    });
    if (!customer) throw new NotFoundException("Cliente não encontrado.");
    return customer;
  }

  async assertCustomerNameAvailable(name: string, tenantId: string, ignoreId?: string) {
    const cleanName = name.trim().replace(/\s+/g, " ");
    const duplicate = await this.prisma.customer.findFirst({
      where: {
        tenantId,
        archivedAt: null,
        name: { equals: cleanName, mode: "insensitive" },
        ...(ignoreId ? { id: { not: ignoreId } } : {}),
      },
      select: { id: true },
    });
    if (duplicate) {
      throw new ConflictException({
        code: "CUSTOMER_ALREADY_EXISTS",
        message: `Empresa do Contato "${cleanName}" já existente.`,
      });
    }
  }

  async findCustomerBranchOrThrow(customerId: string, branchId: string, tenantId: string) {
    const branch = await this.prisma.customerBranch.findFirst({
      where: { id: branchId, customerId, tenantId, archivedAt: null },
    });
    if (!branch) throw new NotFoundException("Filial do cliente não encontrada.");
    return branch;
  }

  async findCustomerDepartmentOrThrow(customerId: string, departmentId: string, tenantId: string) {
    const department = await this.prisma.customerDepartment.findFirst({
      where: { id: departmentId, customerId, tenantId, archivedAt: null },
    });
    if (!department) throw new NotFoundException("Departamento do cliente não encontrado.");
    return department;
  }

  async assertCustomerManager(
    managerContactId: string | null | undefined,
    customerId: string,
    tenantId: string,
  ) {
    if (!managerContactId) return;
    const contact = await this.prisma.contact.findFirst({
      where: { id: managerContactId, customerId, tenantId, archivedAt: null },
      select: { id: true },
    });
    if (!contact) {
      throw new BadRequestException("O gestor deve ser um contato ativo deste cliente.");
    }
  }

  private assertCanWriteCustomFields(
    values: unknown,
    current: Pick<AuthenticatedUser, "roleKey" | "permissions">,
  ) {
    if (values !== undefined && !canReadContactAdditionalFields(current))
      throw new ForbiddenException(
        "Permissão de Campos Adicionais necessária para alterar estes valores.",
      );
    if (
      values !== undefined &&
      (values === null ||
        typeof values !== "object" ||
        Array.isArray(values) ||
        Object.keys(values).length > 500)
    )
      throw new BadRequestException("Valores de campos adicionais inválidos.");
  }
  private async saveCustomerCustomFields(
    tx: Prisma.TransactionClient,
    current: AuthenticatedUser,
    customerId: string,
    values: Record<string, string | number | boolean | null> | undefined,
    existing: Prisma.CustomerCustomFieldValueGetPayload<{ include: { field: true } }>[],
    creating: boolean,
  ) {
    if (!canReadContactAdditionalFields(current) || (!creating && values === undefined))
      return existing;
    await tx.$queryRaw(
      Prisma.sql`SELECT id FROM "contact_custom_fields" WHERE "tenantId" = ${current.tenantId} AND "table" = 'CUSTOMERS'::"CustomFieldTable" AND "archivedAt" IS NULL ORDER BY id FOR SHARE`,
    );
    const fields = await tx.contactCustomField.findMany({
      where: { tenantId: current.tenantId, table: "CUSTOMERS", archivedAt: null },
    });
    if (Object.keys(values ?? {}).some((id) => !fields.some((field) => field.id === id)))
      throw new BadRequestException("Alguns campos adicionais não foram encontrados nesta tabela.");
    const saved: Prisma.CustomerCustomFieldValueGetPayload<{ include: { field: true } }>[] = [];
    for (const field of fields) {
      const raw = Object.hasOwn(values ?? {}, field.id)
        ? values![field.id]
        : existing.find((item) => item.fieldId === field.id)?.value;
      if (
        raw !== null &&
        raw !== undefined &&
        !["string", "number", "boolean"].includes(typeof raw)
      )
        throw new BadRequestException(`Valor inválido para ${field.label}.`);
      const value = normalizeContactCustomFieldValue(field, raw);
      if (value.length > 100000)
        throw new BadRequestException(`Valor muito longo para ${field.label}.`);
      if (field.required && !value)
        throw new BadRequestException(`Campo obrigatório: ${field.label}.`);
      if (field.type === "LIST" && value && !validContactListValue(field, value))
        throw new BadRequestException(`Opção inválida para ${field.label}.`);
      if (field.type === "CHECKBOX" && value && !["true", "false", "1", "0"].includes(value))
        throw new BadRequestException(`Valor inválido para ${field.label}.`);
      if (field.type === "DATE" && value && Number.isNaN(new Date(value).getTime()))
        throw new BadRequestException(`Data inválida para ${field.label}.`);
      if (
        field.type === "NUMBER" &&
        value &&
        !/^[+-]?(?=.*\d)[\d.,]+$/.test(value.replace(/R\$|US\$|[$€£¥%\s]/g, ""))
      )
        throw new BadRequestException(`Número inválido para ${field.label}.`);
      if (value && isCityContactCustomField(field.mask)) await this.locations.resolveCity(value);
      saved.push(
        await tx.customerCustomFieldValue.upsert({
          where: { customerId_fieldId: { customerId, fieldId: field.id } },
          create: {
            tenantId: current.tenantId,
            customerId,
            fieldId: field.id,
            fieldTable: "CUSTOMERS",
            value,
          },
          update: { value },
          include: { field: true },
        }),
      );
    }
    return saved;
  }

  serializeCustomer(
    customer: Prisma.CustomerGetPayload<{ include: typeof customerInclude }>,
    current?: Pick<AuthenticatedUser, "roleKey" | "permissions">,
  ) {
    return {
      ...(current
        ? projectContactAdditionalFields(
            customer.tenantId,
            (customer.customFieldValues ?? []).filter((item) => item.field.table === "CUSTOMERS"),
            current,
            { serializeType: (type) => type.toLowerCase(), table: "CUSTOMERS" },
          )
        : {}),
      id: customer.id,
      registrationNumber: (customer as typeof customer & { registrationNumber?: number })
        .registrationNumber,
      tenantId: customer.tenantId,
      nome: customer.name,
      email: customer.email,
      telefone: customer.phone,
      notas: customer.notes,
      contato_responsavel: customer.responsibleContactName,
      cor: customer.color,
      isCustomer: customer.isCustomer,
      isSupplier: customer.isSupplier,
      personType: customer.personType,
      status: customer.status,
      legalName: customer.legalName,
      document: customer.document,
      addressFullEnabled: customer.addressFullEnabled,
      postalCode: customer.postalCode,
      street: customer.street,
      addressNumber: customer.addressNumber,
      addressWithoutNumber: customer.addressWithoutNumber,
      complement: customer.complement,
      neighborhood: customer.neighborhood,
      cityId: customer.cityId,
      city: customer.city,
      state: customer.state,
      country: customer.country,
      contactCount: customer.contacts.length,
      branchCount: customer.branches.length,
      departmentCount: customer.customerDepartments.length,
      branches: customer.branches,
      departments: customer.customerDepartments.map((department) => ({
        ...department,
        manager: department.managerContact,
      })),
      createdAt: customer.createdAt,
      updatedAt: customer.updatedAt,
    };
  }
}
