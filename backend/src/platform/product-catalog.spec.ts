import "reflect-metadata";
import { describe, expect, it } from "vitest";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { normalizeCatalogProduct } from "./product-catalog.service";
import { SaveCatalogProductDto } from "./product-catalog.dto";
import { ProductCatalogController } from "./product-catalog.controller";
import { PLATFORM_PERMISSIONS_KEY } from "./platform-auth.decorator";
const input = {
  name: " Chat ",
  description: " Atendimento ",
  icon: "MessageCircle",
  status: "ACTIVE" as const,
  items: [{ name: " Usuários ", icon: "Users", kind: "USERS" as const }],
};
describe("catálogo comercial", () => {
  it("normaliza produto e itens sem atribuir direitos operacionais", () => {
    expect(normalizeCatalogProduct(input)).toEqual({
      name: "Chat",
      description: "Atendimento",
      icon: "MessageCircle",
      status: "ACTIVE",
      moduleKey: null,
      items: [{ name: "Usuários", icon: "Users", kind: "USERS", position: 0 }],
    });
  });
  it("rejeita itens duplicados após normalização", () => {
    expect(() =>
      normalizeCatalogProduct({
        ...input,
        items: [...input.items, { ...input.items[0], name: "usuários" }],
      }),
    ).toThrow(/distintos/);
  });
  it("rejeita nome e descrição vazios", () => {
    expect(() => normalizeCatalogProduct({ ...input, name: " " })).toThrow();
    expect(() => normalizeCatalogProduct({ ...input, description: " " })).toThrow();
  });
  it("valida tipos e módulos implementados", async () => {
    expect(await validate(plainToInstance(SaveCatalogProductDto, input))).toHaveLength(0);
    expect(
      (
        await validate(
          plainToInstance(SaveCatalogProductDto, {
            ...input,
            moduleKey: "future",
            items: [{ ...input.items[0], kind: "arbitrary" }],
          }),
        )
      ).length,
    ).toBeGreaterThan(0);
  });
  it("mantém permissões centrais para leitura e mutação", () => {
    const proto = ProductCatalogController.prototype;
    expect(Reflect.getMetadata(PLATFORM_PERMISSIONS_KEY, proto.list)).toEqual([
      "platform.plans.read",
    ]);
    expect(Reflect.getMetadata(PLATFORM_PERMISSIONS_KEY, proto.create)).toEqual([
      "platform.plans.create",
    ]);
    expect(Reflect.getMetadata(PLATFORM_PERMISSIONS_KEY, proto.update)).toEqual([
      "platform.plans.update",
    ]);
    expect(Reflect.getMetadata(PLATFORM_PERMISSIONS_KEY, proto.archive)).toEqual([
      "platform.plans.archive",
    ]);
  });
});
