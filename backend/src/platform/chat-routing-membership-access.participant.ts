import type { Prisma } from "../generated/prisma";
import { readControlPolicy } from "../control/control-policy";
import { coerceFeatures, mergeFeatureOverrides } from "./plan-entitlement.service";
import { readProductLicenses } from "./product-license";
/** Batch equivalent of Chat seat checks; does not grant permissions or change allocations. */
export async function licensedChatRoutingMembers(
  tx: Prisma.TransactionClient,
  tenantId: string,
  ids: string[],
) {
  if (!ids.length) return new Set<string>();
  const tenant = await tx.tenant.findUnique({
    where: { id: tenantId },
    select: { featureOverrides: true, status: true },
  });
  if (!tenant || !["ACTIVE", "TRIAL"].includes(tenant.status)) return new Set<string>();
  const control = await readControlPolicy(tx, tenantId);
  const subscription = control
    ? { featuresSnapshot: control.features, compositionSnapshot: control.composition }
    : await tx.tenantSubscription.findFirst({
        where: { tenantId, status: { in: ["TRIALING", "ACTIVE", "PAST_DUE", "SUSPENDED"] } },
        orderBy: { createdAt: "desc" },
        select: { featuresSnapshot: true, compositionSnapshot: true },
      });
  if (!subscription) return new Set<string>();
  const features = control?.rootAvailability
    ? control.features
    : mergeFeatureOverrides(coerceFeatures(subscription.featuresSnapshot), tenant.featureOverrides);
  if (!features.chat) return new Set<string>();
  const licenses = readProductLicenses(subscription.compositionSnapshot);
  if (licenses.legacy) return new Set(ids);
  const product = licenses.products.find((item) => item.moduleKey === "chat");
  if (!product) return new Set<string>();
  if (product.tenantLicense) return new Set(ids);
  if (!product.users) return new Set<string>();
  const used = await tx.productMembershipAccess.count({
    where: {
      tenantId,
      productId: product.productId,
      active: true,
      membership: { status: "ACTIVE", user: { status: "ACTIVE" } },
    },
  });
  if (used > product.users) return new Set<string>();
  const assignments = await tx.productMembershipAccess.findMany({
    where: { tenantId, productId: product.productId, membershipId: { in: ids }, active: true },
    select: { membershipId: true },
  });
  return new Set(assignments.map((item) => item.membershipId));
}
