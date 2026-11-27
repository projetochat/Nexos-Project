import { readUiContractSource as readFileSync } from "@/lib/testing/read-ui-contract-source";
import { describe, expect, it } from "vitest";

const routeFiles = [
  "admin.assinaturas.tsx",
  "admin.financeiro.tsx",
  "admin.tenants.tsx",
  "contatos.tsx",
  "clientes.tsx",
  "chamados.tsx",
  "agendamentos.tsx",
  "atendentes.tsx",
] as const;

describe("cor dos rodapés integrados de grade", () => {
  const sharedFooterSource = readFileSync(
    new URL("../components/grid-pagination-footer.tsx", import.meta.url),
    "utf8",
  );

  for (const routeFile of routeFiles) {
    it(`usa o fundo do cabeçalho em ${routeFile}`, () => {
      const source = readFileSync(new URL(`./${routeFile}`, import.meta.url), "utf8");

      expect(source).toMatch(/GridPaginationFooter|ListFooter/);
      expect(sharedFooterSource).toContain("data-listing-footer");
      const styles = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
      const chromeRule = styles.slice(
        styles.indexOf("table thead, table thead > tr"),
        styles.indexOf("}", styles.indexOf("table thead, table thead > tr")),
      );
      expect(chromeRule).toContain("[data-listing-footer]");
      expect(chromeRule).toContain(
        "background-color:var(--listing-chrome-background,var(--surface-1)) !important",
      );
    });
  }
});
