import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const source = readFileSync(
  new URL("../modules/financial-ledger/workspace.tsx", import.meta.url),
  "utf8",
);
const css = readFileSync(
  new URL("../components/trixus-library/compact-financial-table.css", import.meta.url),
  "utf8",
);
const component = readFileSync(
  new URL("../components/trixus-library/compact-financial-table.tsx", import.meta.url),
  "utf8",
);
describe("larguras da grade compacta exclusiva do Financeiro", () => {
  it("usa componente opt-in sem impor densidade às tabelas comuns", () => {
    expect(component).toContain("data-financial-compact-table");
    expect(source).toContain('<CompactFinancialTable className="w-full min-w-[1120px]">');
    expect(css).toContain("table[data-financial-compact-table]");
    expect(css).toContain("height: 32px");
    expect(css).toContain("font-size: 12px");
    expect(css).toContain("width: 26px !important");
  });
  it("atribui espaço restante ao Cliente e limita crescimento à rolagem da tabela", () => {
    expect(css).toMatch(/\[data-financial-column="name"\]\s*\{\s*width: auto;/);
    expect(css).toContain("table-layout: auto");
    expect(source).toContain("financial-table-scroll min-w-0 w-full max-w-full overflow-x-auto");
    expect(source).toContain('aria-label="Tabela do Financeiro com rolagem horizontal"');
    expect(source).not.toContain("<colgroup>");
    expect(css).toContain("padding: 3px 15.5px");
  });
  it("alinha valores à direita e datas no centro com cabeçalhos correspondentes", () => {
    expect(source).toContain(
      '["Valor bruto", "Desconto", "Juro/Multa", "Valor líquido", "Valor Baixa"].includes(t) ? "text-right"',
    );
    expect(source).toContain('["Emissão", "Vencimento"].includes(t) ? "text-center"');
    expect(source).toContain('i >= 7 && i <= 11 ? "text-right tabular-nums"');
    expect(source).toContain('i === 5 || i === 6 ? "text-center tabular-nums"');
    expect(source).toContain("<RecordActionsHeader");
    expect(source).toContain('className="w-[180px]');
  });
});
