import { commercialModuleKey } from "../platform/commercial-module";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  IsArray,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from "class-validator";
import { isControlRoot } from "./control-root";
import { Prisma } from "../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
import type { AuthenticatedUser } from "../auth/auth.types";
import { buildLegacyControlPolicy } from "./legacy-control-policy";
import { recognizedModuleFeature, readProductLicenses } from "../platform/product-license";
import {
  CONTROL_FEATURE_KEYS,
  CONTROL_MIGRATION_PREFIX,
  CONTROL_POLICY_PREFIX,
  controlPolicyEnabled,
  readControlPolicy,
  validateControlPolicy,
  type ControlPolicy,
  type ResolvedControlPolicy,
} from "./control-policy";

export class SaveControlEntitlementsDto {
  @IsInt() @Min(0) expectedRevision!: number;
  @IsIn(["legacy", "product_allocations"]) mode!: "legacy" | "product_allocations";
  @IsObject() features!: Record<string, boolean>;
  @IsObject() limits!: Record<string, number>;
  @IsOptional() @IsArray() composition?: unknown[] | null;
  @IsString() @MinLength(3) @MaxLength(500) reason!: string;
}

@Injectable()
export class ControlEntitlementsService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  private enabled() {
    if (!controlPolicyEnabled())
      throw new ForbiddenException({ code: "CONTROL_ENTITLEMENTS_NOT_ENABLED" });
  }

  async read(tenantId: string) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { id: true, status: true },
    });
    if (!tenant) throw new NotFoundException("Tenant não encontrada.");
    const policy = await readControlPolicy(this.prisma, tenantId);
    return { tenantId, status: tenant.status, migrated: policy !== null, policy };
  }

  async save(tenantId: string, dto: SaveControlEntitlementsDto, actor: AuthenticatedUser) {
    this.enabled();
    return this.prisma.$transaction((tx) => this.saveInTransaction(tx, tenantId, dto, actor));
  }

  async saveInTransaction(
    tx: Prisma.TransactionClient,
    tenantId: string,
    dto: SaveControlEntitlementsDto,
    actor: AuthenticatedUser,
  ) {
    this.enabled();
    await this.lock(tx, tenantId);
    const previous = await readControlPolicy(tx, tenantId);
    if ((previous?.revision ?? 0) !== dto.expectedRevision)
      throw new ConflictException({ code: "CONTROL_REVISION_CONFLICT" });
    if (
      (previous?.rootAvailability || (await isControlRoot(tx, tenantId))) &&
      (dto.mode !== "legacy" || CONTROL_FEATURE_KEYS.some((key) => dto.features[key] !== true))
    )
      throw new BadRequestException({
        code: "ROOT_TENANT_MODULES_REQUIRED",
        message: "A tenant raiz mantém todos os módulos disponíveis.",
      });
    const policy = validateControlPolicy(
      {
        schemaVersion: 1,
        tenantId,
        revision: dto.expectedRevision + 1,
        mode: dto.mode,
        features: dto.features,
        limits: dto.limits,
        composition: dto.mode === "legacy" ? null : dto.composition,
        compatibility: previous?.compatibility ?? {
          subscriptionId: null,
          planId: null,
          planCode: "CONTROL",
          status: "ACTIVE",
        },
      },
      tenantId,
    );
    await this.validateAllocations(tx, policy);
    return this.persist(tx, policy, previous, actor, dto.reason);
  }

  async importLegacy(tenantId: string, actor: AuthenticatedUser) {
    this.enabled();
    return this.prisma.$transaction((tx) => this.importLegacyInTransaction(tx, tenantId, actor));
  }
  /** Transaction participant for reviewed batch imports. Existing single-import behavior is preserved. */
  async importLegacyInTransaction(
    tx: Prisma.TransactionClient,
    tenantId: string,
    actor: AuthenticatedUser,
  ) {
    await this.lock(tx, tenantId);
    if (await readControlPolicy(tx, tenantId))
      throw new ConflictException({ code: "CONTROL_ALREADY_MIGRATED" });
    const sub = await tx.tenantSubscription.findFirst({
      where: { tenantId, status: { in: ["TRIALING", "ACTIVE", "PAST_DUE", "SUSPENDED"] } },
      orderBy: { createdAt: "desc" },
      include: { plan: true },
    });
    if (!sub) throw new BadRequestException("Contrato legado não encontrado para comparação.");
    const policy = buildLegacyControlPolicy(tenantId, sub);
    // Preserve immutable legacy allocation input, including an empty deny-all composition.
    return this.persist(tx, policy, null, actor, "Explicit legacy entitlement import");
  }

  private async lock(tx: Prisma.TransactionClient, tenantId: string) {
    await tx.$queryRaw(Prisma.sql`SELECT id FROM tenants WHERE id = ${tenantId} FOR UPDATE`);
    if (!(await tx.tenant.findUnique({ where: { id: tenantId }, select: { id: true } })))
      throw new NotFoundException("Tenant não encontrada.");
  }

  private async validateAllocations(tx: Prisma.TransactionClient, policy: ControlPolicy) {
    if (policy.mode === "legacy") return;
    const raw = policy.composition!;
    const licenses = readProductLicenses(raw);
    if (licenses.products.length !== raw.length)
      throw new BadRequestException("Composição técnica inválida.");
    for (const product of licenses.products) {
      if (!recognizedModuleFeature(product.moduleKey))
        throw new BadRequestException("Módulo técnico inválido.");
      const catalog = await tx.catalogProduct.findUnique({
        where: { id: product.productId },
        select: { moduleKey: true },
      });
      if (
        !catalog ||
        commercialModuleKey(catalog.moduleKey) !== commercialModuleKey(product.moduleKey)
      )
        throw new BadRequestException("Produto técnico não pertence ao módulo informado.");
      const [users, connections] = await Promise.all([
        tx.productMembershipAccess.count({
          where: {
            tenantId: policy.tenantId,
            productId: product.productId,
            active: true,
            membership: { status: "ACTIVE", user: { status: "ACTIVE" } },
          },
        }),
        tx.productConnectionAccess.count({
          where: {
            tenantId: policy.tenantId,
            productId: product.productId,
            active: true,
            connection: { archivedAt: null, status: { not: "REMOVED" } },
          },
        }),
      ]);
      if ((!product.tenantLicense && users > product.users) || connections > product.connections)
        throw new ConflictException({ code: "CONTROL_ALLOCATION_BELOW_USAGE" });
    }
  }

  private async persist(
    tx: Prisma.TransactionClient,
    policy: ControlPolicy,
    previous: ResolvedControlPolicy | null,
    actor: AuthenticatedUser,
    reason: string,
  ) {
    if (!reason.trim() || reason.trim().length < 3)
      throw new BadRequestException("Informe o motivo da alteração.");
    for (const [key, value] of [
      [CONTROL_POLICY_PREFIX + policy.tenantId, policy],
      [
        CONTROL_MIGRATION_PREFIX + policy.tenantId,
        { tenantId: policy.tenantId, revision: policy.revision },
      ],
    ] as const) {
      await tx.platformSetting.upsert({
        where: { key },
        create: {
          key,
          value: value as unknown as Prisma.InputJsonValue,
          updatedByUserId: actor.userId,
        },
        update: { value: value as unknown as Prisma.InputJsonValue, updatedByUserId: actor.userId },
      });
    }
    await tx.platformAuditLog.create({
      data: {
        actorUserId: actor.userId,
        actorPlatformRole: actor.platformRole,
        action: "control.entitlements.changed",
        targetType: "tenant",
        targetId: policy.tenantId,
        tenantId: policy.tenantId,
        metadataJson: {
          reason: reason.trim(),
          previous: (previous?.sourcePolicy ?? previous) as unknown as Prisma.InputJsonValue,
          next: policy as unknown as Prisma.InputJsonValue,
        },
      },
    });
    return policy;
  }
}
