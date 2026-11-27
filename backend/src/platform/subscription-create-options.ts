import { BadRequestException, ConflictException } from "@nestjs/common";
import type { Prisma } from "../generated/prisma";

export type SubscriptionCreateOptions = {
  billingPeriod?: "MONTHLY" | "YEARLY";
  tenantSlug?: string;
};
export function subscriptionCreateOptions(input: SubscriptionCreateOptions) {
  input = {
    ...input,
    ...(typeof input.tenantSlug === "string" ? { tenantSlug: input.tenantSlug.toLowerCase() } : {}),
  };
  if (input.billingPeriod !== undefined && !["MONTHLY", "YEARLY"].includes(input.billingPeriod))
    throw new BadRequestException("Selecione o tipo Mensal ou Anual.");
  if (
    input.tenantSlug !== undefined &&
    (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(input.tenantSlug) ||
      input.tenantSlug.length < 3 ||
      input.tenantSlug.length > 63)
  )
    throw new BadRequestException(
      "Informe o identificador da base com 3 a 63 letras minúsculas, números ou hífens.",
    );
  return {
    ...(input.billingPeriod ? { billingPeriod: input.billingPeriod } : {}),
    ...(input.tenantSlug ? { tenantSlug: input.tenantSlug } : {}),
  };
}
export function subscriptionCommercialSnapshot(
  snapshot: unknown,
  options: SubscriptionCreateOptions,
): Prisma.InputJsonObject {
  return {
    ...(snapshot && typeof snapshot === "object" && !Array.isArray(snapshot)
      ? (snapshot as Prisma.InputJsonObject)
      : {}),
    ...subscriptionCreateOptions(options),
  };
}
/** Called under the root registry lock shared with tenant activation. */
export async function assertSubscriptionTenantSlugAvailable(
  tx: Pick<Prisma.TransactionClient, "tenant" | "tenantSubscription">,
  tenantSlug?: string,
) {
  if (!tenantSlug) return;
  if (
    (await tx.tenant.findUnique({ where: { slug: tenantSlug }, select: { id: true } })) ||
    (await tx.tenantSubscription.findFirst({
      where: {
        status: { not: "CANCELLED" },
        commercialSnapshot: { path: ["tenantSlug"], equals: tenantSlug },
      },
      select: { id: true },
    }))
  )
    throw new ConflictException("O identificador da base já está em uso. Escolha outro nome.");
}
export function requestedSubscriptionTenantSlug(snapshot: unknown): string | undefined {
  const value =
    snapshot && typeof snapshot === "object" && !Array.isArray(snapshot)
      ? (snapshot as Record<string, unknown>).tenantSlug
      : undefined;
  if (value === undefined) return undefined;
  if (typeof value !== "string")
    throw new BadRequestException("O identificador da base da assinatura precisa ser revisado.");
  return subscriptionCreateOptions({ tenantSlug: value }).tenantSlug;
}
