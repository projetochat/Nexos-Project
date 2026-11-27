import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const route = readFileSync(new URL("./admin.financeiro.tsx", import.meta.url), "utf8");
const source = readFileSync(new URL("../modules/financial-ledger/workspace.tsx", import.meta.url), "utf8");
const css = readFileSync(new URL("../components/trixus-library/compact-financial-table.css", import.meta.url), "utf8");
describe("visualização atual card/lista do Financeiro", () => {
  it("monta o workspace real e força cards no mobile sem seletores de apresentação", () => {
    expect(route).toContain('return <FinancialWorkspace />');
    expect(source).toContain('mobile = useIsMobile()');
    expect(source).toContain('React.useState<"list" | "cards">("list")');
    expect(source).toContain('!mobile && (');
    expect(source).toContain('<PresentationToggleButton');
    expect(source).toContain('onClick={() => setView("cards")}');
    expect(source).toContain('onClick={() => setView("list")}');
    expect(source).toContain('mobile || view === "cards" ? (');
    expect(source).toContain('grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3');
  });
  it("oferece seleção múltipla na grade preservando as quatro ações e permissões", () => {
    expect(source).toContain('aria-label="Selecionar registros desta página"');
    expect(source).toContain('aria-label={`Selecionar documento ${r.number} de ${r.name}`}');
    expect(source).toContain('previous =>');
    for (const label of ['Visualizar','Duplicar','Editar','Excluir']) expect(source).toContain(`label="${label}"`);
    expect(source).toContain('permission="platform.finance.update"');
    expect(source).toContain('permission={row.invoice ? "platform.subscriptions.update" : "platform.finance.update"}');
    expect(source).toContain('actions(r)');
  });
  it("preserva datas ISO do formulário com DateInput reutilizável e apresenta dd/mm/aaaa", () => {
    expect(source).toContain('<DateInput readOnly={false} value={dueAt} onChange={setDueAt} />');
    expect(source).toContain('r.dueAt.slice(0, 10).split("-").reverse().join("/")');
    expect(source).toContain('dueAt,');
    expect(source).toContain('issuedAt,');
  });
  it("mantém cards soltos e paginação própria ou integrada segundo o modo", () => {
    expect(source).toContain('<RecordCard key={r.source + r.id}>');
    expect(source).toContain('placement={mobile || view === "cards" ? "cards" : "integrated"}');
    expect(source).toContain('visible={paged.length}');
    expect(source).toContain('total={filtered.length}');
    expect(source.slice(0, source.indexOf("function EntryForm")).match(/\{footer\}/g)).toHaveLength(2);
    expect(source).toContain('<DataTableHead>');
    expect(css).toContain('--listing-chrome-background: var(--financial-table-band)');
    expect(source).toContain('financialTableTotals(filtered)');
  });
  it("alinha ações à direita e permite somente operações válidas", () => {
    expect(source).toContain('className="flex justify-end gap-2"');
    expect(source).toContain('row.status === "VOID"');
    expect(source).toContain('["PAID", "VOID", "RELEASED"].includes(row.status)');
    expect(source).not.toContain('row.entry?.subscriptionId');
    expect(source).toContain('(row.paidCents ?? 0) > 0');
    expect(source).toContain('row.invoice?.released || row.invoice?.releasedAt || row.invoice?.paidAt');
    expect(source).toContain('<RecordActionGroup>');
  });
});
