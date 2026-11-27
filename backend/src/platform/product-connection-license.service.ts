import { campaignLicenseModule } from "./commercial-module";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { ArrayMaxSize, ArrayUnique, IsArray, IsUUID } from "class-validator";
import { connectionIdAccess } from "../auth/connection-access";
import type { AuthenticatedUser } from "../auth/auth.types";
import { Prisma } from "../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
import { PlanEntitlementService } from "./plan-entitlement.service";
import { readProductLicenses } from "./product-license";
import { controlPolicyEnabled, readControlPolicy } from "../control/control-policy";

type Db = PrismaService | Prisma.TransactionClient;
export class UpdateConnectionProductsDto {
  @IsArray()
  @ArrayMaxSize(50)
  @ArrayUnique()
  @IsUUID("all", { each: true })
  productIds!: string[];
}
const eligibleModule = (key: string | null) => key === "chat" || key === "campaigns";
async function contract(db: Db, tenantId: string) {
  const control = await readControlPolicy(db, tenantId);
  const subscription = control
    ? { compositionSnapshot: control.composition }
    : await db.tenantSubscription.findFirst({
        where: { tenantId, status: { in: ["TRIALING", "ACTIVE", "PAST_DUE", "SUSPENDED"] } },
        orderBy: { createdAt: "desc" },
        select: { compositionSnapshot: true },
      });
  if (!subscription) throw new ForbiddenException({ code: "PLAN_FEATURE_NOT_AVAILABLE" });
  return readProductLicenses(subscription.compositionSnapshot);
}
/** Explicit tenant limit overrides do not rewrite the frozen commercial snapshot. */
async function connectionAllocationLimit(
  db: Db,
  tenantId: string,
  product: { moduleKey: string | null; connections: number },
) {
  if (product.moduleKey !== "chat") return product.connections;
  const tenant = await db.tenant.findUnique({
    where: { id: tenantId },
    select: { limitOverrides: true, maxConnections: true },
  });
  if (!tenant) throw new ForbiddenException({ code: "TENANT_NOT_OPERATIONAL" });
  const value =
    tenant.limitOverrides &&
    typeof tenant.limitOverrides === "object" &&
    !Array.isArray(tenant.limitOverrides)
      ? (tenant.limitOverrides as Record<string, unknown>).maxConnections
      : undefined;
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : typeof tenant.maxConnections === "number" &&
        Number.isSafeInteger(tenant.maxConnections) &&
        tenant.maxConnections >= 0
      ? tenant.maxConnections
      : product.connections;
}
/** Enforce frozen contractual allocation without consulting today's mutable catalog. */
export async function assertProductConnectionUse(
  db: Db,
  tenantId: string,
  connectionId: string,
  moduleKey: "chat" | "campaigns",
) {
  const licenses = await contract(db, tenantId);
  if (licenses.legacy) return;
  const requiredModule =
    moduleKey === "campaigns" ? campaignLicenseModule(licenses.products) : moduleKey;
  const products = licenses.products.filter(
    (p) => p.moduleKey === requiredModule && p.connections > 0,
  );
  if (!products.length)
    throw new ForbiddenException({
      code: "PRODUCT_CONNECTION_NOT_LICENSED",
      message: "A assinatura atual não possui licença de Chat para esta instância.",
    });
  const access = await db.productConnectionAccess.findFirst({
    where: {
      tenantId,
      connectionId,
      active: true,
      productId: { in: products.map((p) => p.productId) },
      connection: { tenantId, archivedAt: null, status: { not: "REMOVED" } },
    },
    select: { productId: true },
  });
  if (!access)
    throw new ForbiddenException({
      code: "PRODUCT_CONNECTION_ACCESS_REQUIRED",
      message:
        "Esta instância não está vinculada ao produto Chat da assinatura. Verifique a licença e os vínculos da instância.",
    });
  const product = products.find((p) => p.productId === access.productId)!;
  const used = await db.productConnectionAccess.count({
    where: {
      tenantId,
      productId: access.productId,
      active: true,
      connection: { archivedAt: null, status: { not: "REMOVED" } },
    },
  });
  if (used > (await connectionAllocationLimit(db, tenantId, product)))
    throw new ForbiddenException({
      code: "PRODUCT_CONNECTION_LIMIT_REACHED",
      message:
        "O limite de instâncias do produto Chat foi atingido. Revise a licença da assinatura.",
    });
}
@Injectable()
export class ProductConnectionLicenseService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}
  async list(id: string, current: AuthenticatedUser) {
    await this.assertConnection(this.prisma, id, current);
    const licenses = await contract(this.prisma, current.tenantId);
    const entitlements = await new PlanEntitlementService(this.prisma).getEntitlements(
      current.tenantId,
    );
    if (licenses.legacy) return { legacy: true, products: [] };
    const links = await this.prisma.productConnectionAccess.findMany({
      where: { tenantId: current.tenantId, connectionId: id, active: true },
      select: { productId: true },
    });
    return {
      legacy: false,
      products: licenses.products
        .filter((p) => eligibleModule(p.moduleKey))
        .map((p) => ({
          ...p,
          enabled: entitlements.features[p.moduleKey as "chat" | "campaigns"],
          active: links.some((a) => a.productId === p.productId),
        })),
    };
  }
  async replace(id: string, dto: UpdateConnectionProductsDto, current: AuthenticatedUser) {
    return this.prisma.$transaction(async (tx) => {
      // Also serializes assignment to other connections of this tenant, preventing quota races.
      if (controlPolicyEnabled() || typeof tx.platformSetting?.findMany === "function")
        await tx.$queryRaw(
          Prisma.sql`SELECT id FROM tenants WHERE id = ${current.tenantId} FOR UPDATE`,
        );
      else
        await tx.$queryRaw(
          Prisma.sql`SELECT id FROM "tenant_subscriptions" WHERE "tenantId" = ${current.tenantId} ORDER BY id FOR UPDATE`,
        );
      await this.assertConnection(tx, id, current);
      const licenses = await contract(tx, current.tenantId);
      if (licenses.legacy)
        throw new BadRequestException({ code: "PRODUCT_CONNECTION_LEGACY_CONTRACT" });
      const entitlements = await new PlanEntitlementService(
        tx as unknown as PrismaService,
      ).getEntitlements(current.tenantId);
      for (const productId of dto.productIds) {
        const product = licenses.products.find((p) => p.productId === productId);
        if (
          !product ||
          !eligibleModule(product.moduleKey) ||
          product.connections <= 0 ||
          !entitlements.features[product.moduleKey as "chat" | "campaigns"]
        )
          throw new ForbiddenException({
            code: "PRODUCT_CONNECTION_NOT_LICENSED",
            message: "A assinatura atual não possui licença de Chat para esta instância.",
          });
        const used = await tx.productConnectionAccess.count({
          where: {
            tenantId: current.tenantId,
            productId,
            active: true,
            connectionId: { not: id },
            connection: { archivedAt: null, status: { not: "REMOVED" } },
          },
        });
        if (used >= (await connectionAllocationLimit(tx, current.tenantId, product)))
          throw new ConflictException({
            code: "PRODUCT_CONNECTION_LIMIT_REACHED",
            message:
              "O limite de instâncias do produto Chat foi atingido. Revise a licença da assinatura.",
          });
      }
      await tx.productConnectionAccess.updateMany({
        where: {
          tenantId: current.tenantId,
          connectionId: id,
          productId: { notIn: dto.productIds },
        },
        data: { active: false },
      });
      for (const productId of dto.productIds)
        await tx.productConnectionAccess.upsert({
          where: {
            tenantId_productId_connectionId: {
              tenantId: current.tenantId,
              productId,
              connectionId: id,
            },
          },
          create: {
            tenantId: current.tenantId,
            productId,
            connectionId: id,
            createdByUserId: current.userId,
          },
          update: { active: true },
        });
      return { connectionId: id, productIds: dto.productIds };
    });
  }
  private async assertConnection(db: Db, id: string, current: AuthenticatedUser) {
    await new PlanEntitlementService(db as PrismaService).assertTenantOperational(current.tenantId);
    const connection = await db.messagingConnection.findFirst({
      where: {
        AND: [{ id }, connectionIdAccess(current)],
        tenantId: current.tenantId,
        archivedAt: null,
        status: { not: "REMOVED" },
      },
      select: { id: true },
    });
    if (!connection) throw new NotFoundException("Instância inexistente ou não permitida.");
  }
}
