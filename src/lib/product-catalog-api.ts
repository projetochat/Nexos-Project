export type CatalogItemKind = "USERS" | "CONNECTIONS" | "TENANT_LICENSE";
export type CatalogItem = { id?: string; name: string; icon: string; kind: CatalogItemKind };
export type CatalogProductInput = {
  name: string;
  description: string;
  icon: string;
  status: "ACTIVE" | "INACTIVE" | "SUSPENDED";
  moduleKey?: string;
  revision?: number;
  items: CatalogItem[];
};
export type CatalogProduct = CatalogProductInput & {
  registrationNumber?: number;
  id: string;
  revision: number;
  createdAt: string;
  updatedAt: string;
};

/** Submit only editable DTO fields; server identities/timestamps never round-trip as input. */
export function catalogProductDraft(
  product: CatalogProduct,
  duplicate = false,
): CatalogProductInput {
  return {
    name: duplicate ? `${product.name} - Cópia` : product.name,
    description: product.description,
    icon: product.icon,
    status: product.status,
    moduleKey: product.moduleKey ?? undefined,
    revision: duplicate ? undefined : product.revision,
    items: product.items.map((item) => ({
      id: duplicate ? undefined : item.id,
      name: item.name,
      icon: item.icon,
      kind: item.kind,
    })),
  };
}
