import type { PlatformPlanComposition } from "./trixus-api";

export function planCompositionTotal(composition: PlatformPlanComposition[]) {
  return composition.reduce(
    (total, product) =>
      total +
      product.items.reduce((sum, item) => sum + item.quantity * item.referencePriceCents, 0),
    0,
  );
}

/** Explain domain validation without treating a license as a user/connection limit. */
export function planCompositionValidationError(
  composition: PlatformPlanComposition[],
): string | null {
  for (const product of composition) {
    for (const item of product.items) {
      const field = `${product.productName} - ${item.itemName}`;
      if (!Number.isSafeInteger(item.quantity) || item.quantity < 0)
        return `${field}: informe uma quantidade inteira igual ou maior que zero.`;
      if (item.kind === "TENANT_LICENSE" && item.quantity !== 1)
        return `${field}: o item está cadastrado como Licença geral da tenant e aceita somente quantidade 1. Confira o tipo do item no cadastro do produto.`;
      if (!Number.isSafeInteger(item.referencePriceCents) || item.referencePriceCents < 0)
        return `${field}: informe um valor de referência válido.`;
    }
  }
  return Number.isSafeInteger(planCompositionTotal(composition))
    ? null
    : "O total de referência do plano ultrapassa o valor permitido.";
}
