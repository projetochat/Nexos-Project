import type { PlatformSubscription } from "./trixus-api";
/** Sold terms win over the mutable catalogue; legacy rows use their own plan projection. */
export function subscriptionBillingDisplay(
  row: Pick<PlatformSubscription, "monthlyValueCents" | "commercialSnapshot" | "plan">,
) {
  const sold = row.commercialSnapshot;
  const period = sold?.billingPeriod ?? row.plan.billingPeriod;
  return {
    grossCents: row.monthlyValueCents ?? sold?.priceCents ?? 0,
    planName: sold?.name ?? row.plan.name,
    periodLabel:
      period === "YEARLY"
        ? "Anual"
        : period === "MONTHLY"
          ? "Mensal"
          : period === "MANUAL"
            ? "Manual"
            : "Não informado",
  };
}
