import { expect, it } from "vitest";
import { planCompositionValidationError } from "./plan-composition";
import type { PlatformPlanComposition } from "./trixus-api";
const composition = (
  kind: "TENANT_LICENSE" | "USERS" | "CONNECTIONS",
  quantity: number,
): PlatformPlanComposition[] => [
  {
    productId: "chat",
    productName: "CHAT",
    description: "",
    icon: "MessageCircle",
    totalCents: 0,
    items: [
      {
        itemId: "users",
        itemName: "Usuários",
        icon: "Users",
        kind,
        quantity,
        referencePriceCents: 1600,
        totalCents: quantity * 1600,
      },
    ],
  },
];
it("identifies a tenant license incorrectly entered as fifteen users", () => {
  expect(planCompositionValidationError(composition("TENANT_LICENSE", 15))).toContain(
    "CHAT - Usuários: o item está cadastrado como Licença geral da tenant",
  );
});
it("accepts fifteen users and retains the one-license constraint", () => {
  expect(planCompositionValidationError(composition("USERS", 15))).toBeNull();
  expect(planCompositionValidationError(composition("TENANT_LICENSE", 1))).toBeNull();
  expect(planCompositionValidationError(composition("TENANT_LICENSE", 0))).toContain(
    "somente quantidade 1",
  );
});
it("rejects invalid quantities and reference values", () => {
  expect(planCompositionValidationError(composition("USERS", 1.5))).toContain("quantidade inteira");
  const value = composition("USERS", 1);
  value[0].items[0].referencePriceCents = NaN;
  expect(planCompositionValidationError(value)).toContain("valor de referência válido");
});
