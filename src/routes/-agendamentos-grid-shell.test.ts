import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("./chat.agendamentos.tsx", import.meta.url), "utf8");

describe("Agendamentos grid shell", () => {
  it("usa o cabeçalho padronizado dentro de um card sem padding", () => {
    expect(source).toContain('aria-label="Visualização dos agendamentos"');
    expect(source).toContain('aria-label="Visualizar agendamentos em cards"');
    expect(source).toContain('aria-label="Visualizar agendamentos em lista"');
    expect(source).toContain('viewMode === "list" ? "hidden overflow-hidden md:block" : "hidden"');
    expect(source).toContain(
      '<DataTableHead className="border-b border-border bg-surface-2 text-left text-[11px] uppercase tracking-widest text-muted-foreground">',
    );
  });

  it("permite alternar entre cards e lista no desktop e mantém cards no mobile", () => {
    expect(source).toContain("useIsMobile");
    expect(source).toContain('setViewMode("cards")');
    expect(source).toContain('<PresentationToggleButton mode="cards"');
    expect(source).toContain('<PresentationToggleButton mode="list"');
    expect(source).toContain('className="grid gap-3 md:grid-cols-2 lg:grid-cols-4"');
  });

  it("usa rodapé independente e compacto com contagem, lista e paginação", () => {
    expect(source).toContain("data-schedules-grid-footer");
    expect(source).toContain('GridPaginationFooter as="footer"');
    expect(source).toContain('visible={num(shown)} total={num(total)}');
    expect(source).toContain('pageSizeOptions={PAGE_SIZE_OPTIONS}');
    const shared = readFileSync(new URL("../components/grid-pagination-footer.tsx", import.meta.url), "utf8");
    expect(shared).toContain('data-listing-footer');
    expect(shared).toContain('!h-6 !min-h-6 !w-full');
    expect(shared.match(/className="!h-7 !min-h-7 !w-7 !p-0"/g)).toHaveLength(2);
    expect(source).toContain('<div className="overflow-hidden rounded-xl border border-border">');
  });

  it("omite os detalhes técnicos do registro no aviso de exclusão", () => {
    expect(source).toContain("showRecordDetails={false}");
  });
});
