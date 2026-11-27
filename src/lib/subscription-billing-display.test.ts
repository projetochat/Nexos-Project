import { describe, expect, it } from "vitest";
import { subscriptionBillingDisplay } from "./subscription-billing-display";
import type { PlatformSubscription } from "./trixus-api";
const row = {
  monthlyValueCents: null,
  plan: { id: "p", code: "NEW", name: "Nome atual", billingPeriod: "YEARLY" },
  commercialSnapshot: { name: "Plano vendido", priceCents: 19700, billingPeriod: "MONTHLY" },
} as Pick<PlatformSubscription, "monthlyValueCents" | "plan" | "commercialSnapshot">;
describe("subscription sold billing display", () => {
  it("preserves sold name, price and period when catalogue changes", () =>
    expect(subscriptionBillingDisplay(row)).toEqual({
      grossCents: 19700,
      planName: "Plano vendido",
      periodLabel: "Mensal",
    }));
  it("preserves the explicitly contracted value including zero", () =>
    expect(subscriptionBillingDisplay({ ...row, monthlyValueCents: 0 }).grossCents).toBe(0));
  it("does not infer monthly or use a mutable price for legacy missing terms", () =>
    expect(
      subscriptionBillingDisplay({
        monthlyValueCents: null,
        commercialSnapshot: null,
        plan: { id: "p", code: "p", name: "Legado" },
      }),
    ).toEqual({ grossCents: 0, planName: "Legado", periodLabel: "Não informado" }));
});
