import { readUiContractSource as readFileSync } from "@/lib/testing/read-ui-contract-source";
import { describe, expect, it } from "vitest";

const platformDashboard = readFileSync(new URL("./admin.index.tsx", import.meta.url), "utf8");
const platformFinance = readFileSync(new URL("./admin.financeiro.tsx", import.meta.url), "utf8");
const platformSubscriptions = readFileSync(
  new URL("./admin.assinaturas.tsx", import.meta.url),
  "utf8",
);
const bi = readFileSync(new URL("./bi.tsx", import.meta.url), "utf8");
const queues = readFileSync(new URL("./filas.tsx", import.meta.url), "utf8");

describe("Layout dos cards de indicadores", () => {
  it.each([
    ["Dashboard Platform", platformDashboard],
    ["Financeiro Platform", platformFinance],
    ["Assinaturas Platform", platformSubscriptions],
    ["BI", bi],
    ["Filas", queues],
  ])("usa o indicador compartilhado com título, valor e ícone em %s", (_name, source) => {
    expect(source).toContain("<IndicatorCard");
  });

  it("usa cores semânticas nos ícones do Financeiro Platform", () => {
    for (const tone of ["primary", "info", "success", "warning", "destructive"]) {
      expect(platformFinance).toContain(`tone="${tone}"`);
    }
    expect(platformFinance).toContain("bg-primary/10 text-primary");
    expect(platformFinance).toContain("bg-success/15 text-success");
    expect(platformFinance).toContain("bg-destructive/10 text-destructive");
  });
});
