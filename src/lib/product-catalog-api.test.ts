import { expect, it } from "vitest";
import { catalogProductDraft, type CatalogProduct } from "./product-catalog-api";
it("edits and duplicates only fields accepted by the strict API DTO", () => {
  const response = {
    id: "product",
    name: "Chat",
    description: "Description",
    icon: "MessageCircle",
    status: "ACTIVE",
    moduleKey: null,
    revision: 2,
    createdAt: "now",
    updatedAt: "now",
    archivedAt: null,
    items: [
      {
        id: "item",
        productId: "product",
        name: "Users",
        icon: "Users",
        kind: "USERS",
        position: 0,
        archivedAt: null,
      },
    ],
  } as unknown as CatalogProduct;
  const draft = catalogProductDraft(response);
  expect(Object.keys(draft).sort()).toEqual([
    "description",
    "icon",
    "items",
    "moduleKey",
    "name",
    "revision",
    "status",
  ]);
  expect(Object.keys(draft.items[0]).sort()).toEqual(["icon", "id", "kind", "name"]);
  expect(draft.revision).toBe(2);
  const duplicate = catalogProductDraft(response, true);
  expect(duplicate.revision).toBeUndefined();
  expect(duplicate.items[0].id).toBeUndefined();
  expect(duplicate.name).toBe("Chat - Cópia");
});
