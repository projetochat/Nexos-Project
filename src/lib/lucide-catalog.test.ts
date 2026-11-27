import { describe, expect, it } from "vitest";
import { icons } from "lucide-react";
import { lucideCatalogAliases } from "./lucide-catalog-aliases";
import {
  canonicalCatalogIconName,
  catalogIconLabel,
  filterLucideCatalog,
  lucideCatalog,
  lucideCatalogCategories,
  LUCIDE_CATALOG_VERSION,
} from "./lucide-catalog";

describe("installed Lucide catalog", () => {
  it("covers every canonical export from the matching installed version without truncation", () => {
    expect(LUCIDE_CATALOG_VERSION).toBe("0.575.0");
    expect(lucideCatalog).toHaveLength(1688);
    expect(lucideCatalog.map((icon) => icon.name).sort()).toEqual(Object.keys(icons).sort());
    expect(new Set(lucideCatalog.map((icon) => icon.name)).size).toBe(lucideCatalog.length);
    expect(filterLucideCatalog("")).toHaveLength(lucideCatalog.length);
  });
  it("keeps installed saved aliases and the previous Portuguese labels", () => {
    expect(canonicalCatalogIconName("Layers3")).toBe("Layers");
    expect(catalogIconLabel("Layers3")).toBe("Instâncias");
    expect(catalogIconLabel("MessageCircle")).toBe("Chat");
    expect(catalogIconLabel("Stethoscope")).toBe("Clínica");
    expect(canonicalCatalogIconName("not-a-lucide-icon")).toBeUndefined();
    for (const canonical of Object.values(lucideCatalogAliases))
      expect(icons).toHaveProperty(canonical);
    expect(filterLucideCatalog("Layers3").map((icon) => icon.name)).toContain("Layers");
  });
  it.each([
    ["coração", "Heart"],
    ["CORACAO", "Heart"],
    ["engrenagem", "Cog"],
    ["usuário", "UserRound"],
    ["pessoa", "PersonStanding"],
    ["carro", "CarFront"],
    ["veículo", "CarFront"],
    ["mensagem", "MessageSquareText"],
    ["telefone", "PhoneCall"],
    ["camadas", "Layers"],
    ["relógio", "Clock"],
    ["calendário", "CalendarRange"],
    ["lixeira", "Trash2"],
    ["computador", "Laptop"],
    ["segurança", "ShieldAlert"],
    ["dinheiro", "Banknote"],
    ["cartão", "CreditCard"],
    ["radar", "Radar"],
    ["caminhão", "Truck"],
    ["aviao", "Plane"],
    ["car front", "CarFront"],
    ["satellite dish", "SatelliteDish"],
    ["air conditioner", "AirVent"],
  ])("finds %s in Portuguese or original English metadata", (query, name) => {
    expect(filterLucideCatalog(query).map((icon) => icon.name)).toContain(name);
  });
  it("maps all official categories to Portuguese and searches within them", () => {
    const categories = new Set(lucideCatalogCategories.map((category) => category.id));
    expect(categories.size).toBe(43);
    for (const icon of lucideCatalog)
      for (const category of icon.categories) expect(categories.has(category)).toBe(true);
    const medical = filterLucideCatalog("coração", "medical");
    expect(medical.some((icon) => icon.name === "Heart")).toBe(true);
    expect(medical.every((icon) => icon.categories.includes("medical"))).toBe(true);
    expect(filterLucideCatalog("not-an-existing-search-term")).toHaveLength(0);
  });
});
