import { BadRequestException } from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";

export const COMMERCIAL_MONEY_MAX = 2_147_483_647;
export const COMMERCIAL_ITEM_KINDS = ["USERS", "CONNECTIONS", "TENANT_LICENSE"] as const;
export type CommercialItem = {
  id: string;
  name: string;
  kind: (typeof COMMERCIAL_ITEM_KINDS)[number];
};
export type ProductInput = {
  code: string;
  name: string;
  description: string;
  icon?: string;
  status?: string;
  items: unknown[];
  expectedRevision?: number;
};
export type CompositionInput = Array<{
  productId: string;
  items: Array<{ itemId: string; quantity: number; unitPriceCents: number }>;
}>;
export type CompositionSnapshot = Array<{
  productId: string;
  productName: string;
  items: Array<
    CommercialItem & { quantity: number; unitPriceCents: number; referenceCents: number }
  >;
}>;

export function text(value: unknown, max = 150) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max)
    throw new BadRequestException("Texto obrigatório ou inválido.");
  return value.trim();
}
export function money(value: unknown) {
  if (!Number.isInteger(value) || (value as number) < 0 || (value as number) > COMMERCIAL_MONEY_MAX)
    throw new BadRequestException("Valor monetário inválido.");
  return value as number;
}
export function quantity(value: unknown) {
  if (!Number.isSafeInteger(value) || (value as number) < 0 || (value as number) > 1_000_000)
    throw new BadRequestException("Quantidade inválida.");
  return value as number;
}
export function currency(value: unknown) {
  if (typeof value !== "string" || !/^[A-Z]{3}$/.test(value))
    throw new BadRequestException("Moeda inválida.");
  return value;
}
export function date(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}(?:T.*(?:Z|[+-]\d{2}:\d{2}))?$/.test(value))
    throw new BadRequestException("Data inválida.");
  const parsed = new Date(value);
  const day = value.slice(0, 10);
  const calendar = new Date(day + "T00:00:00.000Z");
  if (
    !Number.isFinite(parsed.getTime()) ||
    !Number.isFinite(calendar.getTime()) ||
    calendar.toISOString().slice(0, 10) !== day
  )
    throw new BadRequestException("Data inválida.");
  return parsed;
}
export function calendarDate(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    throw new BadRequestException("Informe uma data no formato AAAA-MM-DD.");
  return date(value);
}
export function normalizeProduct(input: ProductInput, previous: CommercialItem[] = []) {
  const seen = new Set<string>();
  if (!Array.isArray(input.items) || input.items.length > 50)
    throw new BadRequestException("Itens inválidos.");
  const items = input.items.map((value) => {
    if (!value || typeof value !== "object" || Array.isArray(value))
      throw new BadRequestException("Item inválido.");
    const row = value as Record<string, unknown>;
    if (Object.keys(row).some((key) => !["id", "name", "kind"].includes(key)))
      throw new BadRequestException("Propriedade de item inválida.");
    const name = text(row.name);
    const normalized = name.normalize("NFKC").toLocaleLowerCase("pt-BR");
    if (seen.has(normalized) || !COMMERCIAL_ITEM_KINDS.includes(row.kind as never))
      throw new BadRequestException("Nome ou tipo de item inválido/duplicado.");
    seen.add(normalized);
    const old = row.id ? previous.find((item) => item.id === row.id) : null;
    if (row.id && (!old || old.kind !== row.kind))
      throw new BadRequestException("Item não pertence ao produto ou mudou de tipo.");
    return { id: old?.id ?? randomUUID(), name, kind: row.kind as CommercialItem["kind"] };
  });
  if (new Set(items.map((item) => item.id)).size !== items.length)
    throw new BadRequestException("Identificador de item duplicado.");
  const status = input.status ?? "ACTIVE";
  if (!["ACTIVE", "INACTIVE", "SUSPENDED"].includes(status))
    throw new BadRequestException("Situação inválida.");
  return {
    code: text(input.code, 80),
    name: text(input.name),
    description: text(input.description, 2000),
    icon: input.icon ? text(input.icon, 80) : "Package",
    status,
    items,
  };
}

export function buildComposition(
  input: CompositionInput,
  products: Array<{ id: string; name: string; status: string; items: CommercialItem[] }>,
) {
  if (!Array.isArray(input) || !input.length || input.length > 50)
    throw new BadRequestException("Composição inválida.");
  const seen = new Set<string>();
  let total = 0;
  const snapshot: CompositionSnapshot = input.map((row) => {
    if (!row || typeof row !== "object" || Array.isArray(row))
      throw new BadRequestException("Composição inválida.");
    const product = products.find((product) => product.id === row.productId);
    if (!product || product.status !== "ACTIVE" || seen.has(product.id))
      throw new BadRequestException("Produto inválido ou duplicado.");
    seen.add(product.id);
    if (!Array.isArray(row.items) || row.items.length !== product.items.length)
      throw new BadRequestException("Informe todos os itens do produto.");
    const ids = new Set<string>();
    const items = row.items.map((selected) => {
      if (!selected || typeof selected !== "object" || Array.isArray(selected))
        throw new BadRequestException("Item inválido.");
      const item = product.items.find((item) => item.id === selected.itemId);
      if (!item || ids.has(item.id)) throw new BadRequestException("Item inválido ou duplicado.");
      ids.add(item.id);
      const count = quantity(selected.quantity);
      const price = money(selected.unitPriceCents);
      if (item.kind === "TENANT_LICENSE" && count !== 1)
        throw new BadRequestException("Licença geral deve ter quantidade um.");
      const reference = money(count * price);
      total = money(total + reference);
      return { ...item, quantity: count, unitPriceCents: price, referenceCents: reference };
    });
    return { productId: product.id, productName: product.name, items };
  });
  return { snapshot, referenceCents: total };
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, value]) => [key, canonical(value)]),
    );
  return value;
}
export const commercialFingerprint = (value: unknown) =>
  createHash("sha256")
    .update(JSON.stringify(canonical(value)))
    .digest("hex");
