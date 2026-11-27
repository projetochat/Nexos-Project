import { expectSourceContains } from "@/lib/testing/source-code-contract";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const route = readFileSync(new URL("./admin.financeiro.tsx", import.meta.url), "utf8");
const source = readFileSync(
  new URL("../modules/financial-ledger/workspace.tsx", import.meta.url),
  "utf8",
);
const css = readFileSync(
  new URL("../components/trixus-library/compact-financial-table.css", import.meta.url),
  "utf8",
);
describe("visualização atual card/lista do Financeiro", () => {
  it("monta o workspace real e força cards no mobile sem seletores de apresentação", () => {
    expectSourceContains(route, "return <FinancialWorkspace />");
    expectSourceContains(source, "mobile = useIsMobile()");
    expectSourceContains(source, 'React.useState<"list" | "cards">("list")');
    expectSourceContains(source, "!mobile && (");
    expectSourceContains(source, "<PresentationToggleButton");
    expectSourceContains(source, 'onClick={() => setView("cards")}');
    expectSourceContains(source, 'onClick={() => setView("list")}');
    expectSourceContains(source, 'mobile || view === "cards" ? (');
    expectSourceContains(source, "grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3");
  });
  it("oferece seleção múltipla na grade preservando as quatro ações e permissões", () => {
    expectSourceContains(source, 'aria-label="Selecionar registros desta página"');
    expectSourceContains(source, "aria-label={`Selecionar documento ${r.number} de ${r.name}`}");
    expectSourceContains(source, "(previous) =>");
    for (const label of ["Visualizar", "Duplicar", "Editar", "Excluir"])
      expectSourceContains(source, `label="${label}"`);
    expectSourceContains(source, 'permission="platform.finance.update"');
    expectSourceContains(
      source,
      'permission={row.invoice ? "platform.subscriptions.update" : "platform.finance.update"}',
    );
    expectSourceContains(source, "actions(r)");
  });
  it("preserva datas ISO do formulário com DateInput reutilizável e apresenta dd/mm/aaaa", () => {
    expectSourceContains(
      source,
      "<DateInput readOnly={false} value={dueAt} onChange={setDueAt} />",
    );
    expectSourceContains(source, 'r.dueAt.slice(0, 10).split("-").reverse().join("/")');
    expectSourceContains(source, "dueAt,");
    expectSourceContains(source, "issuedAt,");
  });
  it("mantém cards soltos e paginação própria ou integrada segundo o modo", () => {
    expectSourceContains(source, "<RecordCard key={r.source + r.id}>");
    expectSourceContains(source, 'placement={mobile || view === "cards" ? "cards" : "integrated"}');
    expectSourceContains(source, "visible={paged.length}");
    expectSourceContains(source, "total={filtered.length}");
    expect(source.slice(0, source.indexOf("function EntryForm")).match(/\{footer\}/g)).toHaveLength(
      2,
    );
    expectSourceContains(source, "<DataTableHead>");
    expectSourceContains(css, "--listing-chrome-background: var(--financial-table-band)");
    expectSourceContains(source, "financialTableTotals(filtered)");
  });
  it("alinha ações à direita e permite somente operações válidas", () => {
    expectSourceContains(source, 'className="flex justify-end gap-2"');
    expectSourceContains(source, 'row.status === "VOID"');
    expectSourceContains(source, '["PAID", "VOID", "RELEASED"].includes(row.status)');
    expectSourceContains(source, "row.entry?.subscriptionId", false);
    expectSourceContains(source, "(row.paidCents ?? 0) > 0");
    expectSourceContains(
      source,
      "row.invoice?.released || row.invoice?.releasedAt || row.invoice?.paidAt",
    );
    expectSourceContains(source, "<RecordActionGroup>");
  });
});
