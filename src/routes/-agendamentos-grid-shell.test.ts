import { expectSourceContains } from "@/lib/testing/source-code-contract";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("./chat.agendamentos.tsx", import.meta.url), "utf8");

describe("Agendamentos grid shell", () => {
  it("usa o cabeçalho padronizado dentro de um card sem padding", () => {
    expectSourceContains(source, 'aria-label="Visualização dos agendamentos"');
    expectSourceContains(source, 'aria-label="Visualizar agendamentos em cards"');
    expectSourceContains(source, 'aria-label="Visualizar agendamentos em lista"');
    expectSourceContains(
      source,
      'viewMode === "list" ? "hidden overflow-hidden md:block" : "hidden"',
    );
    expectSourceContains(
      source,
      '<DataTableHead className="border-b border-border bg-surface-2 text-left text-[11px] uppercase tracking-widest text-muted-foreground">',
    );
  });

  it("permite alternar entre cards e lista no desktop e mantém cards no mobile", () => {
    expectSourceContains(source, "useIsMobile");
    expectSourceContains(source, 'setViewMode("cards")');
    expectSourceContains(source, '<PresentationToggleButton mode="cards"');
    expectSourceContains(source, '<PresentationToggleButton mode="list"');
    expectSourceContains(source, 'className="grid gap-3 md:grid-cols-2 lg:grid-cols-4"');
  });

  it("usa rodapé independente e compacto com contagem, lista e paginação", () => {
    expectSourceContains(source, "data-schedules-grid-footer");
    expectSourceContains(source, 'GridPaginationFooter as="footer"');
    expectSourceContains(source, "visible={num(shown)} total={num(total)}");
    expectSourceContains(source, "pageSizeOptions={PAGE_SIZE_OPTIONS}");
    const shared = readFileSync(
      new URL("../components/grid-pagination-footer.tsx", import.meta.url),
      "utf8",
    );
    expectSourceContains(shared, "data-listing-footer");
    expectSourceContains(shared, "!h-6 !min-h-6 !w-full");
    expect(shared.match(/className="!h-7 !min-h-7 !w-7 !p-0"/g)).toHaveLength(2);
    expectSourceContains(
      source,
      '<div className="overflow-hidden rounded-xl border border-border">',
    );
  });

  it("omite os detalhes técnicos do registro no aviso de exclusão", () => {
    expectSourceContains(source, "showRecordDetails={false}");
  });
});
