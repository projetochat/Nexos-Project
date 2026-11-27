import type { CatalogItem, CatalogProductInput } from "./product-catalog-api";
export type ProductItemChoice = "USERS" | "USERS_CONNECTIONS" | "TENANT_LICENSE";
export const isChatProduct = (moduleKey?: string) =>
  moduleKey === "chat" || moduleKey === "campaigns";
export function productItemChoice(
  product: Pick<CatalogProductInput, "moduleKey" | "items">,
): ProductItemChoice | "" {
  const kinds = product.items.map((item) => item.kind);
  if (
    kinds.length === 2 &&
    isChatProduct(product.moduleKey) &&
    kinds.includes("USERS") &&
    kinds.includes("CONNECTIONS")
  )
    return "USERS_CONNECTIONS";
  if (kinds.length === 1 && (kinds[0] === "USERS" || kinds[0] === "TENANT_LICENSE"))
    return kinds[0];
  return "";
}
export function chooseProductItems(
  product: Pick<CatalogProductInput, "moduleKey" | "items">,
  choice: ProductItemChoice,
): CatalogItem[] {
  if (choice === "USERS_CONNECTIONS" && !isChatProduct(product.moduleKey))
    throw Error("Usuário + Instância está disponível somente para Chat.");
  const kinds =
    choice === "USERS_CONNECTIONS" ? (["USERS", "CONNECTIONS"] as const) : ([choice] as const);
  return kinds.map(
    (kind) =>
      product.items.find((item) => item.kind === kind) ?? {
        kind,
        name:
          kind === "USERS"
            ? "Usuários"
            : kind === "CONNECTIONS"
              ? "Instâncias"
              : "Licença geral na tenant",
        icon: kind === "USERS" ? "Users" : kind === "CONNECTIONS" ? "Layers3" : "KeyRound",
      },
  );
}
