import { describe, it, expect } from "vitest";
import { commercialModuleKey, campaignLicenseModule } from "./commercial-module";
import { normalizeCatalogProduct } from "./product-catalog.service";
import { resolveComposition } from "./commercial-composition";
import { readProductLicenses } from "./product-license";
describe("Campanhas como recurso comercial do Chat", () => {
  it("normaliza entradas antigas para Chat nas novas gravações do catálogo", () => {
    expect(commercialModuleKey("campaigns")).toBe("chat");
    expect(
      normalizeCatalogProduct({
        name: "Campanhas",
        description: "Recurso",
        icon: "Megaphone",
        status: "ACTIVE",
        moduleKey: "campaigns",
        items: [],
      }).moduleKey,
    ).toBe("chat");
  });
  it("impede vender Chat e Campanhas como dois módulos na mesma composição nova", () => {
    const products = ["chat", "campaigns"].map((moduleKey, i) => ({
      id: String(i),
      name: moduleKey,
      description: "",
      icon: "",
      moduleKey,
      status: "ACTIVE",
      archivedAt: null,
      items: [],
    }));
    expect(() =>
      resolveComposition(
        products.map((p) => ({ productId: p.id, items: [] })),
        products,
      ),
    ).toThrow(/dois produtos/);
  });
  it("restringe novas instâncias do catálogo ao Chat", () => {
    const dto = {
      name: "Produto",
      description: "Descrição",
      icon: "Users",
      status: "ACTIVE" as const,
      items: [
        { name: "Usuários", icon: "Users", kind: "USERS" as const },
        { name: "Instâncias", icon: "Layers3", kind: "CONNECTIONS" as const },
      ],
    };
    expect(() => normalizeCatalogProduct({ ...dto, moduleKey: "tickets" })).toThrow(
      /somente para Chat/,
    );
    expect(normalizeCatalogProduct({ ...dto, moduleKey: "chat" }).items).toHaveLength(2);
  });
  it("mantém snapshots e cotas históricos independentes", () => {
    const snapshot = [
      { productId: "a", moduleKey: "chat", items: [{ kind: "USERS", quantity: 2 }] },
      { productId: "b", moduleKey: "campaigns", items: [{ kind: "USERS", quantity: 3 }] },
    ];
    const original = JSON.stringify(snapshot);
    const result = readProductLicenses(snapshot);
    expect(result.products.map((p) => p.users)).toEqual([2, 3]);
    expect(JSON.stringify(snapshot)).toBe(original);
    expect(campaignLicenseModule(result.products)).toBe("chat");
    expect(campaignLicenseModule([{ moduleKey: "chat" }])).toBe("chat");
  });
});
