import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const routeSource = readFileSync(
  new URL("./configuracoes.padrao-cadastros.tsx", import.meta.url),
  "utf8",
);
const layoutSource = readFileSync(new URL("../lib/settings-catalog.ts", import.meta.url), "utf8");

describe("D29 registration uppercase settings", () => {
  it("places the settings entry immediately before additional fields", () => {
    expect(layoutSource.indexOf("title:'Padrão de Cadastros'")).toBeGreaterThan(-1);
    expect(layoutSource.indexOf("title:'Padrão de Cadastros'")).toBeLessThan(
      layoutSource.indexOf("title:'Campos Adicionais'"),
    );
    expect(layoutSource).toContain("icon:'text'");
    const hub = readFileSync(new URL("../components/settings-hub.tsx", import.meta.url), "utf8");
    expect(hub).toContain('entry.icon === "text"');
    expect(hub).toContain(">Aa</span>");
    expect(hub).toContain("md:grid-cols-3 2xl:grid-cols-4");
  });

  it("exposes all supported independent toggles with accessible switch semantics", () => {
    const keys = [
      "contacts",
      "contactCompanies",
      "contactDepartments",
      "contactProfiles",
      "attendants",
      "accessProfiles",
      "departments",
      "tags",
      "botFlows",
      "aiAgents",
      "ticketTitles",
    ];
    for (const key of keys) expect(routeSource).toContain(`key: "${key}"`);
    expect(routeSource).not.toContain('key: "automations"');
    expect(routeSource).toContain('role="switch"');
    expect(routeSource).toContain("aria-checked={enabled}");
  });

  it("requires conversion confirmation and documents modules without persistence", () => {
    expect(routeSource).toContain("Converter registros existentes?");
    expect(routeSource).toContain("confirmExistingConversion: true");
    expect(routeSource).toContain("Módulo ainda sem cadastro persistido.");
    expect(routeSource).toContain(
      "Ao desativar, registros já convertidos permanecem em maiúsculas.",
    );
    expect(routeSource).toContain("border-blue-200 bg-blue-50");
    expect(routeSource).toContain("text-blue-800");
  });
});
