import { expectSourceContains } from "@/lib/testing/source-code-contract";
import { readUiContractSource as readFileSync } from "@/lib/testing/read-ui-contract-source";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("./chamados.tsx", import.meta.url), "utf8");

describe("Grade de Chamados", () => {
  it("usa o cabeçalho e o rodapé compactos do padrão de grades", () => {
    expectSourceContains(source, '<DataTableHead className="bg-surface-2">');
    expectSourceContains(
      source,
      "text-left text-[11px] font-semibold uppercase tracking-wider text-muted-foreground",
    );
    expectSourceContains(source, "<GridPaginationFooter");
    expectSourceContains(source, "visible={tickets.data.items.length}");
    expectSourceContains(source, "total={tickets.data.total}");
    expectSourceContains(source, 'ariaLabelPrefix="chamados"');
    expect(source.match(/\{paginationFooter\}/g)).toHaveLength(2);
  });

  it("pagina a consulta e integra o rodapé também aos cards", () => {
    expectSourceContains(source, "const [page, setPage] = React.useState(1)");
    expectSourceContains(source, "const [pageSize, setPageSize] = React.useState(25)");
    expectSourceContains(source, "tickets.data?.totalPages ?? page");
    expectSourceContains(source, "page,\n    pageSize,");
    expectSourceContains(source, 'viewMode === "cards"');
    expectSourceContains(
      source,
      'className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3"',
    );
    expectSourceContains(
      source,
      'className="mt-3 overflow-hidden rounded-xl border border-border"',
    );
    expectSourceContains(source, "Ordenar por", false);
    expectSourceContains(source, "text-muted-foreground md:hidden", false);
    expectSourceContains(source, "chamados encontrados", false);
  });

  it("usa olho e remove Departamento apenas da tabela desktop", () => {
    const listStart = source.indexOf('className={viewMode === "list"');
    const listEnd = source.indexOf("{paginationFooter}", listStart);
    const desktopList = source.slice(listStart, listEnd);

    expectSourceContains(desktopList, '<Eye className="h-4 w-4" />');
    expectSourceContains(desktopList, '<MoreHorizontal className="h-4 w-4" />', false);
    expectSourceContains(desktopList, ">Departamento</DataTableHeaderCell>", false);
    expectSourceContains(desktopList, 'ticket.department?.name ?? "Sem departamento"', false);
    expectSourceContains(source.slice(0, listStart), 'label="Departamento"');
  });

  it("exibe data e hora sem vírgula entre os valores", () => {
    expectSourceContains(source, '.replace(",", "")');
  });

  it("reserva espaço para o protocolo completo e compacta as demais colunas", () => {
    expect(source).toMatch(/className="w-32 px-3 py-3"\s*>\s*<ColumnSortButton\s+label="ID"/);
    expect(source).toMatch(
      /className="w-\[260px\] px-3 py-3"\s*>\s*<ColumnSortButton\s+label="Título"/,
    );
    expectSourceContains(
      source,
      '<RecordActionsHeader className="w-16 px-3 py-3 text-center">Ações</RecordActionsHeader>',
    );
    expectSourceContains(
      source,
      '<DataTableCell className="whitespace-nowrap px-3 py-3 font-mono text-xs">',
    );
    expectSourceContains(source, "max-w-[260px] truncate px-3 py-3");
  });
});
