import { coerceFeatures, coerceLimits } from "../platform/plan-entitlement.service";
import { CONTROL_FEATURE_KEYS, validateControlPolicy } from "./control-policy";

export type LegacyControlSource = {
  id: string;
  planId: string;
  status: string;
  featuresSnapshot: unknown;
  limitsSnapshot: unknown;
  compositionSnapshot: unknown;
  plan: { code: string };
};

/** Exact current import semantics; preview and mutation share this builder, never a write. */
export function buildLegacyControlPolicy(tenantId: string, sub: LegacyControlSource) {
  const base = coerceFeatures(sub.featuresSnapshot);
  return validateControlPolicy(
    {
      schemaVersion: 1,
      tenantId,
      revision: 1,
      mode: sub.compositionSnapshot == null ? "legacy" : "product_allocations",
      features: Object.fromEntries(
        CONTROL_FEATURE_KEYS.map((key) => [key, key === "subscriptions" ? false : base[key]]),
      ),
      limits: coerceLimits(sub.limitsSnapshot),
      composition: sub.compositionSnapshot ?? null,
      compatibility: {
        subscriptionId: sub.id,
        planId: sub.planId,
        planCode: sub.plan.code,
        status: sub.status,
      },
    },
    tenantId,
  );
}
