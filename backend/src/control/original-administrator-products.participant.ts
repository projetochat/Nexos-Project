import { ConflictException, UnauthorizedException } from "@nestjs/common";
import { Prisma } from "../generated/prisma";
import { readControlPolicy } from "./control-policy";
import { appendPlatformAudit } from "./audit-append.participant";
import { readProductLicenses } from "../platform/product-license";
import { coerceFeatures, mergeFeatureOverrides } from "../platform/plan-entitlement.service";
import {
  claimOriginalTenantAdministratorForMembership,
  readOriginalTenantAdministrator,
} from "../auth/original-tenant-administrator";

/** Control-owned allocation participant, inside the Identity caller transaction. Never broadens a contract or profile. */
export async function reserveOriginalAdministratorProducts(
  tx: Prisma.TransactionClient,
  input: { tenantId: string; membershipId: string; userId: string },
) {
  await tx.$queryRaw(Prisma.sql`SELECT id FROM tenants WHERE id = ${input.tenantId} FOR UPDATE`);
  const member = await tx.tenantMembership.findFirst({
    where: {
      id: input.membershipId,
      tenantId: input.tenantId,
      userId: input.userId,
      status: "ACTIVE",
      user: { status: "ACTIVE" },
      role: { key: "tenant_admin", active: true },
      tenant: { status: { in: ["ACTIVE", "TRIAL"] } },
    },
    select: { id: true, tenant: { select: { featureOverrides: true } } },
  });
  if (!member) throw new UnauthorizedException("Administrador da organização inativo.");
  const original = await readOriginalTenantAdministrator(tx, input.tenantId);
  if (!original || original.membershipId !== input.membershipId || original.userId !== input.userId)
    return;
  const control = await readControlPolicy(tx, input.tenantId);
  const subscription = control
    ? { compositionSnapshot: control.composition, featuresSnapshot: control.features }
    : await tx.tenantSubscription.findFirst({
        where: { tenantId: input.tenantId, status: { in: ["TRIALING", "ACTIVE", "PAST_DUE"] } },
        orderBy: { createdAt: "desc" },
        select: { compositionSnapshot: true, featuresSnapshot: true },
      });
  const licenses = readProductLicenses(subscription?.compositionSnapshot);
  if (licenses.legacy || control?.rootAvailability) return;
  const features = mergeFeatureOverrides(
    coerceFeatures(subscription?.featuresSnapshot),
    member.tenant.featureOverrides,
  );
  const linked = await tx.productMembershipAccess.findMany({
    where: { tenantId: input.tenantId, membershipId: input.membershipId, active: true },
    select: { productId: true },
  });
  const pending = licenses.products.filter(
    (product) =>
      !product.tenantLicense &&
      product.users > 0 &&
      features[product.moduleKey as keyof typeof features] === true &&
      (product.moduleKey !== "campaigns" || features.chat === true) &&
      !linked.some((link) => link.productId === product.productId),
  );
  // Check every allocation before writing any: the shared tenant lock serializes the seat writers.
  for (const product of pending) {
    const occupied = await tx.productMembershipAccess.count({
      where: {
        tenantId: input.tenantId,
        productId: product.productId,
        active: true,
        membershipId: { not: input.membershipId },
        membership: { status: "ACTIVE", user: { status: "ACTIVE" } },
      },
    });
    if (occupied >= product.users)
      throw new ConflictException({
        code: "PRODUCT_USERS_LIMIT_REACHED",
        message: "Não há assento contratado disponível para o administrador original.",
      });
  }
  if (pending.length)
    await claimOriginalTenantAdministratorForMembership(
      tx,
      input.tenantId,
      input.membershipId,
      input.userId,
    );
  for (const product of pending) {
    await tx.productMembershipAccess.upsert({
      where: {
        tenantId_productId_membershipId: {
          tenantId: input.tenantId,
          productId: product.productId,
          membershipId: input.membershipId,
        },
      },
      create: {
        tenantId: input.tenantId,
        membershipId: input.membershipId,
        productId: product.productId,
        createdByUserId: input.userId,
      },
      update: { active: true },
    });
  }
  if (pending.length)
    await appendPlatformAudit(tx, {
      data: {
        actorUserId: input.userId,
        actorPlatformRole: "USER",
        action: "original_administrator.product_seats_reserved",
        targetType: "tenant_membership",
        targetId: input.membershipId,
        tenantId: input.tenantId,
        metadataJson: { productIds: pending.map((product) => product.productId) },
      },
    });
}
