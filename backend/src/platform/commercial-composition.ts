import { commercialModuleKey } from "./commercial-module";
import { BadRequestException } from "@nestjs/common";
import { Prisma } from "../generated/prisma";
import type { PlanCompositionProductDto } from "./platform.dto";

type CatalogProduct = {
  id: string;
  name: string;
  description: string;
  icon: string;
  moduleKey: string | null;
  status: string;
  archivedAt: Date | null;
  items: Array<{ id: string; name: string; icon: string; kind: string; archivedAt: Date | null }>;
};
export function resolveComposition(input: PlanCompositionProductDto[], products: CatalogProduct[]) {
  const seen = new Set<string>();
  const modules = new Set<string>();
  return input.map((entry) => {
    const product = products.find(
      (row) => row.id === entry.productId && row.status === "ACTIVE" && !row.archivedAt,
    );
    if (!product || seen.has(entry.productId))
      throw new BadRequestException("Selecione produtos ativos e distintos.");
    const moduleKey = commercialModuleKey(product.moduleKey);
    if (moduleKey && modules.has(moduleKey))
      throw new BadRequestException("Um módulo não pode aparecer em dois produtos no mesmo plano.");
    if (moduleKey) modules.add(moduleKey);
    seen.add(entry.productId);
    const metrics = new Set<string>();
    const itemIds = new Set<string>();
    const items = entry.items.map((selected) => {
      const item = product.items.find((row) => row.id === selected.itemId && !row.archivedAt);
      if (!item || itemIds.has(selected.itemId))
        throw new BadRequestException("Item inválido ou duplicado no produto.");
      itemIds.add(selected.itemId);
      if (["USERS", "CONNECTIONS", "TENANT_LICENSE"].includes(item.kind)) {
        if (metrics.has(item.kind))
          throw new BadRequestException("Métrica de licenciamento duplicada no produto.");
        metrics.add(item.kind);
      }
      if (
        !Number.isSafeInteger(selected.quantity) ||
        selected.quantity < 0 ||
        selected.quantity > 1000000 ||
        !Number.isSafeInteger(selected.referencePriceCents) ||
        selected.referencePriceCents < 0 ||
        selected.referencePriceCents > 2147483647 ||
        (item.kind === "TENANT_LICENSE" && selected.quantity !== 1)
      )
        throw new BadRequestException(
          "Quantidade ou valor de referência inválido. Licença geral exige quantidade 1.",
        );
      const totalCents = selected.quantity * selected.referencePriceCents;
      if (!Number.isSafeInteger(totalCents) || totalCents > 2147483647)
        throw new BadRequestException("Total do item excede o limite permitido.");
      return {
        itemId: item.id,
        itemName: item.name,
        icon: item.icon,
        kind: item.kind,
        quantity: selected.quantity,
        referencePriceCents: selected.referencePriceCents,
        totalCents,
      };
    });
    const totalCents = items.reduce((total, item) => total + item.totalCents, 0);
    if (totalCents > 2147483647)
      throw new BadRequestException("Total do produto excede o limite permitido.");
    return {
      productId: product.id,
      productName: product.name,
      description: product.description,
      icon: product.icon,
      moduleKey,
      items,
      totalCents,
    };
  });
}
export async function prepareComposition(
  tx: Prisma.TransactionClient,
  input: PlanCompositionProductDto[],
) {
  // Match catalog writer lock order: products first, then their items, each in stable ID order.
  const ids = [...new Set(input.map((row) => row.productId))].sort();
  if (ids.length) {
    await tx.$queryRaw(
      Prisma.sql`SELECT id FROM "catalog_products" WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE`,
    );
    await tx.$queryRaw(
      Prisma.sql`SELECT id FROM "catalog_product_items" WHERE "productId" IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE`,
    );
  }
  const products = await tx.catalogProduct.findMany({
    where: { id: { in: input.map((row) => row.productId) } },
    include: { items: true },
  });
  return resolveComposition(input, products);
}
export function planSnapshot(plan: {
  id: string;
  code: string;
  name: string;
  description: string | null;
  billingPeriod: string;
  priceCents: number | null;
  currency: string;
  trialDays: number;
  effectiveAt?: Date | null;
  composition?: unknown;
  features: unknown;
  limits: unknown;
}) {
  return JSON.parse(
    JSON.stringify({
      planId: plan.id,
      code: plan.code,
      name: plan.name,
      description: plan.description,
      billingPeriod: plan.billingPeriod,
      priceCents: plan.priceCents,
      currency: plan.currency,
      trialDays: plan.trialDays,
      effectiveAt: plan.effectiveAt?.toISOString() ?? null,
      composition: plan.composition ?? null,
      features: plan.features,
      limits: plan.limits,
    }),
  ) as Prisma.InputJsonValue;
}
export async function recordContractRevision(
  tx: Prisma.TransactionClient,
  subscription: { id: string; revision?: number; [key: string]: unknown },
  actorUserId: string,
  reason: string,
) {
  const snapshot = JSON.parse(
    JSON.stringify({
      ...subscription,
      plan: undefined,
      tenant: undefined,
      client: undefined,
      history: undefined,
      invoices: undefined,
      revisions: undefined,
      planVersion: undefined,
    }),
  ) as Prisma.InputJsonValue;
  await tx.subscriptionRevision.create({
    data: {
      subscriptionId: subscription.id,
      number: subscription.revision ?? 1,
      snapshot,
      actorUserId,
      reason,
    },
  });
}
