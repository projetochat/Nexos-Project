import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { IsUUID, isUUID } from "class-validator";
import { PrismaService } from "../prisma/prisma.service";
import type { AuthenticatedUser } from "../auth/auth.types";
import { resolveRootTenantRegistry, ROOT_TENANT_REGISTRY_KEY } from "../auth/root-tenant-registry";
export class SaveRootTenantDto {
  @IsUUID() tenantId!: string;
  @IsUUID() confirmRootTenantId!: string;
}
@Injectable()
export class RootTenantRegistryService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ConfigService) private readonly config: ConfigService,
  ) {}
  async read(actor: AuthenticatedUser) {
    const registration = await resolveRootTenantRegistry(this.config, this.prisma);
    const memberships = await this.prisma.tenantMembership.findMany({
      where: {
        userId: actor.userId,
        status: "ACTIVE",
        user: { status: "ACTIVE" },
        role: { active: true, key: { not: "customer_portal" } },
        tenant: { status: { in: ["ACTIVE", "TRIAL"] } },
      },
      select: { tenant: { select: { id: true, name: true, slug: true } } },
      orderBy: { tenantId: "asc" },
    });
    return {
      ...registration,
      locked: registration.source === "environment",
      canUpdate:
        actor.platformPermissions?.includes("platform.settings.update") === true &&
        registration.source !== "environment",
      options: memberships.map((row) => row.tenant),
    };
  }
  async save(dto: SaveRootTenantDto, actor: AuthenticatedUser) {
    if (this.config.get<string>("TRIXUS_ROOT_TENANT_ID")?.trim())
      throw new ConflictException(
        "A tenant raiz está definida na configuração protegida do ambiente e não pode ser substituída por esta tela.",
      );
    if (!isUUID(dto.tenantId) || !isUUID(dto.confirmRootTenantId))
      throw new BadRequestException("Informe identificadores UUID válidos para a tenant raiz.");
    if (dto.tenantId !== dto.confirmRootTenantId)
      throw new BadRequestException(
        "A confirmação deve corresponder ao identificador da tenant escolhida.",
      );
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${ROOT_TENANT_REGISTRY_KEY}))`;
      const tenant = await tx.tenant.findUnique({
        where: { id: dto.tenantId },
        select: { id: true, status: true },
      });
      if (!tenant) throw new NotFoundException("Tenant não encontrada.");
      if (!["ACTIVE", "TRIAL"].includes(tenant.status))
        throw new ConflictException("A tenant raiz deve estar operacional.");
      const membership = await tx.tenantMembership.findFirst({
        where: {
          tenantId: tenant.id,
          userId: actor.userId,
          status: "ACTIVE",
          role: { active: true, key: { not: "customer_portal" } },
          user: { status: "ACTIVE" },
        },
        select: { id: true },
      });
      if (!membership)
        throw new ForbiddenException(
          "É necessário possuir vínculo operacional ativo na tenant selecionada. Nenhum vínculo será criado automaticamente.",
        );
      const previous = await tx.platformSetting.findUnique({
        where: { key: ROOT_TENANT_REGISTRY_KEY },
        select: { value: true },
      });
      await tx.platformSetting.upsert({
        where: { key: ROOT_TENANT_REGISTRY_KEY },
        create: {
          key: ROOT_TENANT_REGISTRY_KEY,
          value: { tenantId: tenant.id },
          updatedByUserId: actor.userId,
        },
        update: { value: { tenantId: tenant.id }, updatedByUserId: actor.userId },
      });
      await tx.platformAuditLog.create({
        data: {
          actorUserId: actor.userId,
          actorPlatformRole: actor.platformRole,
          action: "platform.root_tenant.configured",
          targetType: "tenant",
          targetId: tenant.id,
          tenantId: tenant.id,
          metadataJson: { previous: previous?.value ?? null, tenantId: tenant.id },
        },
      });
    });
    return this.read(actor);
  }
}
