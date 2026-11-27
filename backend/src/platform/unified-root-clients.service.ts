import { foldedSearchWhere } from "../common/search-where";
import { commercialCustomerSelection, commercialCustomerView } from "./commercial-customer";
import { isUUID, isEmail } from "class-validator";
import { effectivePermissions } from "../auth/effective-permissions";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaService } from "../prisma/prisma.service";
import { Prisma } from "../generated/prisma";
import { resolveRootTenantRegistry, ROOT_TENANT_REGISTRY_KEY } from "../auth/root-tenant-registry";
import type { AuthenticatedUser } from "../auth/auth.types";
import type { CreatePlatformClientDto } from "./platform.dto";

export const rootClientSelection = {
  id: true,
  name: true,
  document: true,
  personType: true,
  status: true,
  archivedAt: true,
  responsibleContactName: true,
  email: true,
  city: true,
  state: true,
  country: true,
  cityId: true,
  notes: true,
  commercialProfile: {
    select: {
      id: true,
      customerTenantId: true,
      status: true,
      responsibleName: true,
      responsibleEmail: true,
    },
  },
} satisfies Prisma.CustomerSelect;
@Injectable()
export class UnifiedRootClientsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ConfigService) private readonly config: ConfigService,
  ) {}
  async root(tx: Prisma.TransactionClient | PrismaService, actor?: AuthenticatedUser) {
    const root = await resolveRootTenantRegistry(this.config, tx);
    if (!root.tenantId || (actor && actor.tenantId !== root.tenantId))
      throw new ForbiddenException("Esta operação exige a sessão da raiz registrada.");
    if (actor) {
      const membership = await tx.tenantMembership.findFirst({
        where: {
          id: actor.membershipId,
          userId: actor.userId,
          tenantId: root.tenantId,
          status: "ACTIVE",
          user: { status: "ACTIVE" },
          tenant: { status: { in: ["ACTIVE", "TRIAL"] } },
          role: { active: true, key: { not: "customer_portal" } },
        },
        include: { role: { include: { permissions: { select: { permissionId: true } } } } },
      });
      if (!membership || !effectivePermissions(membership.role).includes("contacts.read"))
        throw new ForbiddenException(
          "O perfil da raiz precisa de leitura de Clientes para selecionar um cadastro Geral.",
        );
    }
    return root.tenantId;
  }
  async options(
    query: { q?: string; page?: number | string; pageSize?: number | string },
    actor: AuthenticatedUser,
  ) {
    const tenantId = await this.root(this.prisma, actor);
    const page = Math.max(1, Math.trunc(Number(query.page) || 1));
    const pageSize = Math.min(100, Math.max(1, Math.trunc(Number(query.pageSize) || 25)));
    const q = query.q?.trim();
    const where: Prisma.CustomerWhereInput = await foldedSearchWhere(
      this.prisma,
      "Customer",
      { tenantId },
      {
        tenantId,
        archivedAt: null,
        status: { not: "CANCELLED" },
        ...(q
          ? {
              OR: [
                { name: { contains: q, mode: "insensitive" } },
                { document: { contains: q, mode: "insensitive" } },
              ],
            }
          : {}),
      },
    );
    const [items, total] = await this.prisma.$transaction([
      this.prisma.customer.findMany({
        where,
        select: rootClientSelection,
        orderBy: [{ name: "asc" }, { id: "asc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.customer.count({ where }),
    ]);
    return {
      items: items.map((customer) => ({
        ...customer,
        rootCustomerLink: customer.commercialProfile
          ? {
              platformClientId: customer.commercialProfile.id,
              tenantId: customer.commercialProfile.customerTenantId,
            }
          : null,
      })),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }
  async assertLinked(tx: Prisma.TransactionClient, clientId: string) {
    const tenantId = await this.root(tx);
    const profile = await tx.customerCommercialProfile.findUnique({
      where: { id: clientId },
      include: {
        customer: {
          select: {
            ...commercialCustomerSelection,
            status: true,
            archivedAt: true,
            personType: true,
          },
        },
      },
    });
    const link = profile
      ? {
          tenantId: profile.customerTenantId,
          customerId: profile.customerId,
          customer: profile.customer,
        }
      : null;
    if (!link || link.tenantId !== tenantId)
      throw new ConflictException(
        "Associe o cliente da Central ao cadastro Geral da raiz antes de continuar.",
      );
    if (link.customer.archivedAt || link.customer.status === "CANCELLED")
      throw new ConflictException(
        "O cliente Geral está arquivado ou cancelado. Revise seu cadastro antes de continuar.",
      );
    return link;
  }
  async register(dto: CreatePlatformClientDto, actor: AuthenticatedUser) {
    try {
      return await this.prisma.$transaction((tx) => this.registerInTransaction(tx, dto, actor));
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")
        throw new ConflictException("Este cliente já possui perfil comercial. Atualize a seleção.");
      throw error;
    }
  }
  async registerInTransaction(
    tx: Prisma.TransactionClient,
    dto: CreatePlatformClientDto,
    actor: AuthenticatedUser,
  ) {
    if (!isUUID(dto.customerId))
      throw new BadRequestException("Selecione um cliente do cadastro Geral da raiz.");
    if (dto.responsibleEmail?.trim() && !isEmail(dto.responsibleEmail.trim()))
      throw new BadRequestException("Informe um e-mail válido para o responsável pelo acesso.");
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${ROOT_TENANT_REGISTRY_KEY}))`;
    const tenantId = await this.root(tx, actor);
    await tx.$queryRaw(
      Prisma.sql`SELECT id FROM customers WHERE id=${dto.customerId} AND "tenantId"=${tenantId} FOR UPDATE`,
    );
    const customer = await tx.customer.findFirst({
      where: { id: dto.customerId, tenantId, archivedAt: null, status: { not: "CANCELLED" } },
      select: { ...rootClientSelection, personType: true },
    });
    if (!customer) throw new NotFoundException("Cliente Geral não disponível na raiz.");
    const existing = await tx.customerCommercialProfile.findUnique({
      where: {
        customerTenantId_customerId: { customerTenantId: tenantId, customerId: customer.id },
      },
      include: { customer: { select: commercialCustomerSelection } },
    });
    if (existing) {
      if (
        existing.responsibleName !== dto.responsibleName?.trim() ||
        existing.responsibleEmail !== dto.responsibleEmail?.trim().toLowerCase() ||
        existing.status !== (dto.status ?? "ACTIVE")
      )
        throw new ConflictException(
          "O perfil comercial já existe. Altere o responsável por um fluxo administrativo explícito.",
        );
      return commercialCustomerView(existing);
    }
    const status = dto.status ?? "ACTIVE";
    if (!customer.city || !customer.state)
      throw new BadRequestException("Complete a cidade e a UF no cadastro Geral.");
    const responsibleName = dto.responsibleName?.trim() ?? "",
      responsibleEmail = dto.responsibleEmail?.trim().toLowerCase() ?? "";
    if (status !== "PROSPECTING" && (!responsibleName || !responsibleEmail))
      throw new BadRequestException("Informe o responsável e o e-mail para o acesso da tenant.");
    // Same root lock serializes registration with edits of common data.
    const normalized = customer.document?.replace(/\D/g, "") ?? "";
    if (normalized) {
      const duplicates = await tx.$queryRaw<Array<{ id: string }>>(
        Prisma.sql`SELECT p.id FROM customer_commercial_profiles p JOIN customers c ON c.id=p."customerId" AND c."tenantId"=p."customerTenantId" WHERE regexp_replace(coalesce(c.document,''),'[^0-9]','','g')=${normalized} AND p."customerId"<>${customer.id} LIMIT 1`,
      );
      if (duplicates.length)
        throw new ConflictException(
          "O documento já pertence a outro perfil comercial. Não mescle clientes automaticamente.",
        );
    }
    const profile = await tx.customerCommercialProfile.create({
      data: {
        customerTenantId: tenantId,
        customerId: customer.id,
        responsibleName,
        responsibleEmail,
        status,
        registeredAt: dto.registeredAt ? new Date(dto.registeredAt) : new Date(),
        linkedByUserId: actor.userId,
      },
      include: { customer: { select: commercialCustomerSelection } },
    });
    await tx.platformAuditLog.create({
      data: {
        actorUserId: actor.userId,
        actorPlatformRole: actor.platformRole,
        action: "customer.commercial_profile.created",
        targetType: "customer_commercial_profile",
        targetId: profile.id,
        tenantId,
        metadataJson: { customerId: customer.id },
      },
    });
    return commercialCustomerView(profile);
  }
}
