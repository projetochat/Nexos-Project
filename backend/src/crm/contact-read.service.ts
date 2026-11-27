import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import type { AuthenticatedUser } from "../auth/auth.types";
import { projectContactAdditionalFields } from "../auth/contact-additional-fields-access";
import { ContactCompanyRole, Prisma } from "../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
import { ContactCatalogService } from "./contact-catalog.service";

export const contactInclude = {
  customer: { select: { id: true, name: true, color: true } },
  customerBranch: { select: { id: true, name: true, city: true, state: true } },
  customerDepartment: { select: { id: true, name: true } },
  contactDepartment: { select: { id: true, name: true, color: true } },
  contactProfile: { select: { id: true, name: true, color: true } },
  tags: { include: { tag: true } },
  customFieldValues: {
    where: { field: { archivedAt: null, table: "CONTACTS" as const } },
    include: { field: true },
  },
} satisfies Prisma.ContactInclude;

/** Read-only contact projection; no messaging clients, queues, timers or portal writers. */
@Injectable()
export class ContactReadService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}
  private get contactCatalogs() {
    return new ContactCatalogService(this.prisma);
  }
  private serializeContactCatalog(
    item: Parameters<ContactCatalogService["serializeContactCatalog"]>[0],
  ) {
    return this.contactCatalogs.serializeContactCatalog(item);
  }
  async findContact(id: string, current: AuthenticatedUser) {
    return this.serializeContact(await this.findContactOrThrow(id, current.tenantId), {
      additionalFieldsViewer: current,
    });
  }
  async contactOptions(current: AuthenticatedUser) {
    const [connections, departments, profiles, tags] = await this.prisma.$transaction([
      this.prisma.messagingConnection.findMany({
        where: {
          tenantId: current.tenantId,
          archivedAt: null,
          status: { in: ["CONNECTED", "DISCONNECTED"] },
        },
        orderBy: { name: "asc" },
        select: {
          id: true,
          name: true,
          color: true,
          externalReference: true,
          ownerPhoneNormalized: true,
          status: true,
        },
      }),
      this.prisma.customerDepartment.findMany({
        where: { tenantId: current.tenantId, archivedAt: null },
        orderBy: [{ customer: { name: "asc" } }, { name: "asc" }],
        include: {
          customer: { select: { id: true, name: true } },
          _count: { select: { contacts: true } },
        },
      }),
      this.prisma.contactProfile.findMany({
        where: { tenantId: current.tenantId, archivedAt: null },
        orderBy: { name: "asc" },
      }),
      this.prisma.tag.findMany({
        where: { tenantId: current.tenantId, archivedAt: null },
        orderBy: { name: "asc" },
      }),
    ]);
    return {
      instances: connections.map((connection) => ({
        id: connection.id,
        value: connection.id,
        name: connection.name,
        color: connection.color,
        externalReference: connection.externalReference,
        ownerPhone: connection.ownerPhoneNormalized,
        status: connection.status,
      })),
      departments: departments.map((item) => ({
        id: item.id,
        tenantId: item.tenantId,
        nome: item.name,
        descricao: item.customer.name,
        cor: "#3B82F6",
        customerId: item.customerId,
        customerName: item.customer.name,
        active: item.active,
        contactCount: item._count.contacts,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
      })),
      profiles: profiles.map((item) => this.serializeContactCatalog(item)),
      tags: tags.map((tag) => this.serializeTag(tag)),
    };
  }

  async findContactOrThrow(id: string, tenantId: string) {
    const contact = await this.prisma.contact.findFirst({
      where: { id, tenantId, archivedAt: null },
      include: contactInclude,
    });
    if (!contact) throw new NotFoundException("Contato não encontrado.");
    return contact;
  }

  serializeContact(
    contact: Prisma.ContactGetPayload<{ include: typeof contactInclude }>,
    meta?: {
      lifecycle?: "created" | "restored" | "linked";
      additionalFieldsViewer?: Pick<AuthenticatedUser, "roleKey" | "permissions">;
    },
  ) {
    const customFieldValues = contact.customFieldValues.filter(
      (item) =>
        item.tenantId === contact.tenantId &&
        (item.field.table ?? "CONTACTS") === "CONTACTS" &&
        item.field.tenantId === contact.tenantId,
    );
    const instanceIds = contact.instanceIds.length
      ? contact.instanceIds
      : contact.instance
        ? [contact.instance]
        : [];
    const effectiveDepartment = contact.customerDepartment
      ? {
          id: contact.customerDepartment.id,
          name: contact.customerDepartment.name,
          source: "CUSTOMER" as const,
        }
      : null;
    return {
      id: contact.id,
      tenantId: contact.tenantId,
      nome: contact.name,
      telefone: contact.phone,
      normalizedPhone: contact.normalizedPhone,
      avatar_url: contact.avatarUrl,
      customer_id: contact.customerId,
      customerBranchId: contact.customerBranchId,
      customerBranch: contact.customerBranch,
      customerDepartmentId: contact.customerDepartmentId,
      customerDepartment: contact.customerDepartment,
      effectiveDepartment,
      effectiveDepartmentId: effectiveDepartment?.id ?? null,
      customerAccessProfile: contact.customerAccessProfile,
      portalLogin: contact.portalLogin,
      portalAccessActive: contact.portalAccessActive,
      active: contact.active,
      email: contact.email,
      departamento: effectiveDepartment?.name ?? null,
      departmentId: contact.departmentId,
      contactDepartmentId: contact.contactDepartmentId,
      contactDepartment: contact.contactDepartment
        ? {
            id: contact.contactDepartment.id,
            nome: contact.contactDepartment.name,
            cor: contact.contactDepartment.color,
          }
        : null,
      contactProfileId: contact.contactProfileId,
      contactProfile: contact.contactProfile
        ? {
            id: contact.contactProfile.id,
            nome: contact.contactProfile.name,
            cor: contact.contactProfile.color,
          }
        : null,
      nivel_gerencia: roleLabel(contact.companyRole),
      instancia: contact.instance,
      instanceIds,
      customer: contact.customer
        ? { id: contact.customer.id, nome: contact.customer.name, cor: contact.customer.color }
        : null,
      tags: contact.tags.map((item) => this.serializeTag(item.tag)),
      ...projectContactAdditionalFields(
        contact.tenantId,
        customFieldValues,
        meta?.additionalFieldsViewer ?? { roleKey: "", permissions: [] },
      ),
      lifecycle: meta?.lifecycle,
      createdAt: contact.createdAt,
      updatedAt: contact.updatedAt,
    };
  }

  serializeTag(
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

function roleLabel(role: ContactCompanyRole | null) {
  const labels: Record<ContactCompanyRole, string> = {
    COLABORADOR: "Colaborador",
    SUPERVISOR: "Supervisor",
    GERENTE: "Gerente",
    DIRETORIA: "Diretoria",
  };
  return role ? labels[role] : null;
}
