import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { ArrayMaxSize, ArrayUnique, IsArray, IsUUID } from "class-validator";
import { Prisma } from "../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
import { readProductLicenses } from "./product-license";
import { controlPolicyEnabled, readControlPolicy } from "../control/control-policy";
export class UpdateMembershipProductsDto {
  @IsArray() @ArrayMaxSize(50) @ArrayUnique() @IsUUID("all", { each: true }) productIds!: string[];
}
@Injectable()
export class ProductMembershipLicenseService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}
  async list(tenantId: string, membershipId: string) {
    const membership = await this.prisma.tenantMembership.findFirst({
      where: { id: membershipId, tenantId, role: { key: { not: "customer_portal" } } },
      select: { id: true },
    });
    if (!membership) throw new NotFoundException("Vínculo interno não encontrado.");
    const control = await readControlPolicy(this.prisma, tenantId);
    const sub = control
      ? { compositionSnapshot: control.composition }
      : await this.prisma.tenantSubscription.findFirst({
          where: { tenantId, status: { in: ["TRIALING", "ACTIVE", "PAST_DUE", "SUSPENDED"] } },
          orderBy: { createdAt: "desc" },
          select: { compositionSnapshot: true },
        });
    const licenses = readProductLicenses(sub?.compositionSnapshot);
    const links = licenses.legacy
      ? []
      : await this.prisma.productMembershipAccess.findMany({
          where: { tenantId, membershipId, active: true },
          select: { productId: true },
        });
    return {
      ...licenses,
      products: licenses.products.map((p) => ({
        ...p,
        active: p.tenantLicense || links.some((a) => a.productId === p.productId),
      })),
    };
  }
  async replace(
    tenantId: string,
    membershipId: string,
    dto: UpdateMembershipProductsDto,
    actorUserId: string,
    actorPlatformRole: "USER" | "ADMIN" | "SUPPORT" | "READONLY" = "USER",
  ) {
    return this.prisma.$transaction(async (tx) => {
      if (controlPolicyEnabled() || typeof tx.platformSetting?.findMany === "function")
        await tx.$queryRaw(Prisma.sql`SELECT id FROM tenants WHERE id = ${tenantId} FOR UPDATE`);
      else
        await tx.$queryRaw(
          Prisma.sql`SELECT id FROM "tenant_subscriptions" WHERE "tenantId" = ${tenantId} ORDER BY id FOR UPDATE`,
        );
      const membership = await tx.tenantMembership.findFirst({
        where: {
          id: membershipId,
          tenantId,
          status: "ACTIVE",
          user: { status: "ACTIVE" },
          role: { key: { not: "customer_portal" }, active: true },
        },
        select: { id: true },
      });
      if (!membership) throw new NotFoundException("Vínculo interno ativo não encontrado.");
      const control = await readControlPolicy(tx, tenantId);
      const sub = control
        ? { compositionSnapshot: control.composition }
        : await tx.tenantSubscription.findFirst({
            where: { tenantId, status: { in: ["TRIALING", "ACTIVE", "PAST_DUE"] } },
            orderBy: { createdAt: "desc" },
            select: { compositionSnapshot: true },
          });
      if (!sub) throw new BadRequestException("Contrato operacional não encontrado.");
      const licenses = readProductLicenses(sub.compositionSnapshot);
      if (licenses.legacy)
        throw new BadRequestException("Contrato legado preserva o licenciamento existente.");
      for (const id of dto.productIds) {
        const product = licenses.products.find((p) => p.productId === id);
        if (!product || product.tenantLicense || !product.users)
          throw new BadRequestException("Produto sem assentos contratados.");
        const count = await tx.productMembershipAccess.count({
          where: {
            tenantId,
            productId: id,
            active: true,
            membershipId: { not: membershipId },
            membership: { status: "ACTIVE", user: { status: "ACTIVE" } },
          },
        });
        if (count >= product.users)
          throw new ConflictException({ code: "PRODUCT_USERS_LIMIT_REACHED" });
      }
      await tx.productMembershipAccess.updateMany({
        where: { tenantId, membershipId, productId: { notIn: dto.productIds } },
        data: { active: false },
      });
      for (const productId of dto.productIds)
        await tx.productMembershipAccess.upsert({
          where: { tenantId_productId_membershipId: { tenantId, productId, membershipId } },
          create: { tenantId, productId, membershipId, createdByUserId: actorUserId },
          update: { active: true },
        });
      await tx.platformAuditLog.create({
        data: {
          actorUserId,
          actorPlatformRole,
          action: "product_membership_access.changed",
          targetType: "tenant_membership",
          targetId: membershipId,
          tenantId,
          metadataJson: { productIds: dto.productIds },
        },
      });
      return { membershipId, productIds: dto.productIds };
    });
  }
}
