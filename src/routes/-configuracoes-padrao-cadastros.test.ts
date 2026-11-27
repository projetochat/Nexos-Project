import { expectSourceContains } from "@/lib/testing/source-code-contract";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const routeSource = readFileSync(
  new URL("./configuracoes.padrao-cadastros.tsx", import.meta.url),
  "utf8",
);
const layoutSource = readFileSync(new URL("../lib/settings-catalog.ts", import.meta.url), "utf8");

describe("D29 registration uppercase settings", () => {
  it("places the settings entry immediately before additional fields", () => {
    expect(layoutSource.search(/title\s*:\s*["']Padrão de Cadastros["']/)).toBeGreaterThan(-1);
    expect(layoutSource.search(/title\s*:\s*["']Padrão de Cadastros["']/)).toBeLessThan(
      layoutSource.search(/title\s*:\s*["']Campos Adicionais["']/),
    );
    expectSourceContains(layoutSource, "icon:'text'");
    const hub = readFileSync(new URL("../components/settings-hub.tsx", import.meta.url), "utf8");
    expectSourceContains(hub, 'entry.icon === "text"');
    expectSourceContains(hub, ">Aa</span>");
    expectSourceContains(hub, "md:grid-cols-3 2xl:grid-cols-4");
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
    for (const key of keys) expectSourceContains(routeSource, `key: "${key}"`);
    expectSourceContains(routeSource, 'key: "automations"', false);
    expectSourceContains(routeSource, 'role="switch"');
    expectSourceContains(routeSource, "aria-checked={enabled}");
  });

  it("requires conversion confirmation and documents modules without persistence", () => {
    expectSourceContains(routeSource, "Converter registros existentes?");
    expectSourceContains(routeSource, "confirmExistingConversion: true");
    expectSourceContains(routeSource, "Módulo ainda sem cadastro persistido.");
    expectSourceContains(
      routeSource,
      "Ao desativar, registros já convertidos permanecem em maiúsculas.",
    );
    expectSourceContains(routeSource, "border-blue-200 bg-blue-50");
    expectSourceContains(routeSource, "text-blue-800");
  });
});
