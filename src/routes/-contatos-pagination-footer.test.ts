import { readUiContractSource as readFileSync } from "@/lib/testing/read-ui-contract-source";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("./contatos.tsx", import.meta.url), "utf8");
const footerStart = source.lastIndexOf("data-contacts-list-footer");
const binding = source.slice(footerStart, source.indexOf("</Card>", footerStart));
const footer = readFileSync(
  new URL("../components/grid-pagination-footer.tsx", import.meta.url),
  "utf8",
);

describe("rodapé da grade de contatos", () => {
  it("mantém seletor e navegação compactos sem alterar a paginação", () => {
    expect(footer).toContain("px-3 py-1.5 text-xs");
    expect(footer).not.toContain("sm:py-3");
    expect(footer).toContain('className="w-16 shrink-0"');
    expect(footer).toContain(
      'className="!h-6 !min-h-6 !w-full !rounded-md !px-2 !py-0 !pr-6 !text-xs"',
    );
    expect(footer.match(/!h-7 !min-h-7 !w-7 !p-0/g)).toHaveLength(2);
    expect(binding).toContain("pageSizeOptions={PAGE_SIZE_OPTIONS}");
    expect(binding).toContain("onPageSize={setPageSize}");
    expect(footer).toContain("onPageSize(Number(event.target.value))");
  });

  it("mantém o rodapé separado do balão dos cards", () => {
    expect(binding).toContain('viewMode === "cards"');
    expect(binding).toContain('"mt-3 overflow-hidden rounded-xl border border-border"');
    expect(source).toContain('className="hidden gap-3 md:grid md:grid-cols-3 2xl:grid-cols-4"');
    expect(source).not.toContain(
      'className="hidden gap-3 p-4 md:grid md:grid-cols-1 lg:grid-cols-2 xl:grid-cols-3"',
    );
  });

  it("oferece até 5.000 registros sem manter a opção antiga de 10.000", () => {
    expect(source).toContain(
      "const PAGE_SIZE_OPTIONS = [10, 25, 50, 100, 500, 1000, 5000] as const;",
    );
    expect(source).not.toContain(
      "const PAGE_SIZE_OPTIONS = [25, 50, 100, 500, 1000, 10000] as const;",
    );
  });
});
