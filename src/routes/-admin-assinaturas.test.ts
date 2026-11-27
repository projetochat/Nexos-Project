import { expectSourceContains } from "@/lib/testing/source-code-contract";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("./admin.assinaturas.tsx", import.meta.url), "utf8");
const listSource = source.slice(0, source.indexOf("function CreateForm"));

describe("tela administrativa de assinaturas", () => {
  it("usa o placeholder minúsculo nas datas mobile quando o período é Todos", () => {
    expect(
      source.match(/mobilePlaceholder=\{period === "all" \? "dd\/mm\/aaaa" : undefined\}/g),
    ).toHaveLength(2);
  });

  it("apresenta filtros antes dos indicadores, com datas por último", () => {
    const filterPanel = source.indexOf("data-platform-filter-grid");
    const indicators = source.indexOf("{statusCards.map((card)");
    expect(filterPanel).toBeGreaterThan(-1);
    expect(indicators).toBeGreaterThan(filterPanel);
    const filters = source.slice(filterPanel, indicators);
    expect(filters.indexOf('label="Dt. Inicial"')).toBeGreaterThan(
      filters.indexOf('label="Período"'),
    );
    expect(filters.indexOf('label="Dt. Final"')).toBeGreaterThan(
      filters.indexOf('label="Dt. Inicial"'),
    );
    expectSourceContains(filters, "<ClearFiltersButton onClick={clearFilters} />");
    expectSourceContains(source, "filterSubscriptionListing(rows");
    expectSourceContains(source, "filtered.forEach((row) =>");
  });

  it("separa cadastro e espera financeira sem perder os filtros", () => {
    const cardsSource = source.slice(
      source.indexOf("const statusCards"),
      source.indexOf("function AssinaturasAdmin"),
    );
    const cards = [
      "Trial",
      "Em cadastro",
      "Aguardando financeiro",
      "Financeiro liberado",
      "Ativo",
      "Suspensa",
      "Canceladas",
    ];
    let cursor = 0;
    for (const card of cards) {
      const next = cardsSource.indexOf(`label: "${card}"`, cursor);
      expect(next).toBeGreaterThan(cursor - 1);
      cursor = next + 1;
    }

    expectSourceContains(cardsSource, 'statuses: ["DRAFT"]');
    expectSourceContains(cardsSource, 'statuses: ["PENDING_FINANCE"]');
    expectSourceContains(source, "const statusFilterOptions");
    expectSourceContains(source, '{ status: "DRAFT", label: "Em cadastro" }');
    expectSourceContains(source, '{ status: "PENDING_FINANCE", label: "Aguardando financeiro" }');
    expectSourceContains(source, "statusFilterOptions.map");
    expectSourceContains(source, "item.statuses.includes(normalizeSubscriptionStatus(row.status))");
    expectSourceContains(source, "counts.get(card.key)");
  });

  it("mantém as colunas definidas para a listagem", () => {
    for (const column of [
      "Cliente",
      "Contato responsável",
      "Plano",
      "Tipo",
      "Vlr. mensal (bruto)",
      "Vlr. desconto",
      "Vlr. líquido",
      "Dt./Hr.",
      "Status",
      "Ações",
    ]) {
      expectSourceContains(
        source,
        column === "Ações" ? `>${column}</RecordActionsHeader>` : `label="${column}"`,
      );
    }

    expectSourceContains(
      source,
      'className="w-full min-w-[1100px] table-fixed text-xs xl:text-sm"',
    );
    expectSourceContains(source, '<ColumnSortButton label="Cliente"');
    expectSourceContains(
      source,
      '<DataTableCell className="truncate px-4 py-3 font-medium" title={client.name}>',
    );
    expectSourceContains(
      listSource,
      'className={viewMode === "list" ? "mt-3 overflow-hidden" : "hidden"}',
    );
    expectSourceContains(listSource, 'data-platform-desktop-table className="overflow-x-auto"');
    expectSourceContains(source, "min-w-[1100px]");
    expectSourceContains(source, "min-w-[1500px]", false);
    expectSourceContains(source, "<AdminContainer>");
    expectSourceContains(source, "<IndicatorCard");
    expectSourceContains(source, "iconClassName={card.color}");
    expectSourceContains(
      source,
      'className="w-full text-[11px] font-medium leading-tight text-muted-foreground"',
      false,
    );
    expectSourceContains(source, "truncate text-xs font-medium text-muted-foreground", false);
    expectSourceContains(source, ">Cidade</th>", false);
    expectSourceContains(source, ">UF</th>", false);
    expectSourceContains(source, "formatSubscriptionDate(row.startsAt ?? row.currentPeriodStart)");
    expect(source.match(/formatPlatformCurrency\(/g)?.length).toBeGreaterThanOrEqual(3);
    expectSourceContains(source, 'className="w-[12%]"');
    expectSourceContains(source, 'className="w-[9%]"');
    expectSourceContains(source, 'className="w-[5%]"');
    expectSourceContains(
      source,
      'className="px-2 py-3 text-center leading-tight"><ColumnSortButton label="Dt./Hr."',
    );
    expectSourceContains(source, 'hour: "2-digit"');
    expectSourceContains(source, 'minute: "2-digit"');
    expectSourceContains(source, "createPortal(menu, document.body)");
    expectSourceContains(source, 'className="fixed z-[100] w-56');
  });

  it("mantém cards obrigatórios no mobile e permite alternar no desktop", () => {
    expectSourceContains(
      source,
      'const [viewMode, setViewMode] = React.useState<"cards" | "list">("cards")',
    );
    expectSourceContains(source, 'if (isMobile) {\n      setViewMode("cards");\n      return;');
    expectSourceContains(source, 'className="mt-3 hidden justify-end gap-1 md:flex"');
    expectSourceContains(source, 'aria-label="Visualização das assinaturas"');
    expectSourceContains(source, 'aria-label="Visualizar assinaturas em cards"');
    expectSourceContains(source, 'aria-label="Visualizar assinaturas em lista"');
    expectSourceContains(source, 'viewMode === "cards"');
    expectSourceContains(source, 'viewMode === "list"');
    expectSourceContains(source, "sm:grid-cols-2 xl:grid-cols-3");
  });

  it("mantém os cards sem balão externo e usa rodapé independente", () => {
    expectSourceContains(source, '<DataTableHead className="bg-surface-2">');
    expectSourceContains(source, "<GridPaginationFooter");
    expectSourceContains(source, "visible={visibleRows.length}");
    expectSourceContains(source, "total={filtered.length}");
    expect(source.match(/\{paginationFooter\}/g)).toHaveLength(2);
    expectSourceContains(source, "{visibleRows.map((row) => {");
    expectSourceContains(source, "{visibleRows.map((row) => (");
    expectSourceContains(source, "data-platform-card-shell");
    expectSourceContains(source, '? "mt-3 space-y-3"');
    expectSourceContains(source, 'className="overflow-hidden rounded-xl border border-border"');
    expectSourceContains(source, "md:bg-card md:shadow-card", false);
  });

  it("cria a assinatura sem permitir que o usuário envie um status manual", () => {
    const createCall = source.slice(
      source.indexOf("platformApi.createCustomerSubscription"),
      source.indexOf('toast.success("Assinatura cadastrada.")'),
    );
    expectSourceContains(createCall, "planId,");
    expectSourceContains(createCall, "status:", false);
    expectSourceContains(source, "Em cadastro");
    expectSourceContains(source, "rounded-full bg-sky-500");
    expectSourceContains(source, "setStatus(initial", false);
  });

  it("oferece somente as ações que controlam o fluxo e protege repetição", () => {
    expectSourceContains(source, 'label="Detalhar"');
    expectSourceContains(source, 'label="Gerar financeiro"');
    expectSourceContains(source, 'status === "SUSPENDED" || status === "CANCELLED"');
    expectSourceContains(source, '"FINANCE_RELEASED", "SUSPENDED", "CANCELLED"');
    expectSourceContains(source, ': "Ativar assinatura"');
    expectSourceContains(source, "disabled={disabled || !canGenerateFinance}");
    expectSourceContains(source, "disabled={disabled || !canActivate}");
    expectSourceContains(source, 'label="Suspender assinatura"');
    expectSourceContains(source, 'label="Cancelar assinatura"');
    expectSourceContains(source, "Financeiro já gerado.");
    expectSourceContains(source, "Financeiro ainda não gerado.");
    expectSourceContains(source, "A assinatura já está ativa e não pode ser ativada novamente.");
    expectSourceContains(
      source,
      'if (status === "SUSPENDED" || status === "CANCELLED") return null;',
    );
    expectSourceContains(source, "O registro já se encontra suspenso");
    expectSourceContains(source, "O registro já se encontra cancelado");
    expectSourceContains(
      source,
      'title={reactivating ? "Reativar assinatura" : "Ativar assinatura"}',
    );
    expectSourceContains(source, "setActivationTarget(row)");
    expectSourceContains(source, "toast.error(apiErrorMessageWithRequestId(actionError))");
    expectSourceContains(source, ".subscription(value.id)");
    for (const section of ["Cliente", "Plano", "Assinatura"]) {
      expectSourceContains(source, `title="${section}"`);
    }
    expectSourceContains(source, ">Financeiro</h3>");
    expectSourceContains(source, ">Histórico</h3>");
  });

  it("exibe ações separadas por ícone nos cards e mantém o menu na lista", () => {
    expect(source.match(/<SubscriptionCardActions/g)).toHaveLength(1);
    expect(source.match(/<Actions/g)).toHaveLength(1);
    expectSourceContains(source, 'aria-label="Ações da assinatura"');
    for (const label of [
      "Detalhar",
      "Gerar financeiro",
      "Suspender assinatura",
      "Cancelar assinatura",
    ]) {
      expectSourceContains(source, `label="${label}"`);
    }
    expectSourceContains(source, "title={label}");
    expectSourceContains(source, "aria-label={label}");
  });

  it("calcula o líquido e aplica as regras condicionais de desconto e período", () => {
    expectSourceContains(source, "Math.max(0, grossCents - discountCents)");
    expectSourceContains(source, "O desconto não pode ser maior que o valor mensal.");
    expectSourceContains(source, "Informe o fim do período ou marque Indeterminado.");
    expectSourceContains(source, "disabled={!coupon}");
    expectSourceContains(source, "readOnly={indefinite}");
  });

  it("diferencia cancelamento e suspensão com alertas vermelhos", () => {
    expectSourceContains(source, 'CANCELLED: { label: "Cancelada", tone: "destructive" }');
    expectSourceContains(source, 'value === "SUSPENDED"');
    expectSourceContains(source, "bg-red-600/25 text-red-700");
  });

  it("mantém textos longos de status dentro da borda do selo", () => {
    const badgeSource = source.slice(
      source.indexOf("function StatusBadge"),
      source.indexOf("function Filter"),
    );

    expectSourceContains(badgeSource, "whitespace-normal");
    expectSourceContains(badgeSource, "whitespace-nowrap", false);
    expectSourceContains(badgeSource, 'className="min-w-0 text-center leading-tight"');
  });

  it("explica a exclusão da tenant e a recriação do zero ao reativar", () => {
    expectSourceContains(source, "A Tenant vinculada e todos os seus dados");
    expectSourceContains(source, "excluídos definitivamente");
    expectSourceContains(source, "Uma nova Tenant será criada e configurada do zero");
    expectSourceContains(source, "Os dados da Tenant excluída não serão recuperados");
    expectSourceContains(source, '"Excluída após cancelamento"');
    expectSourceContains(source, "seus dados serão preservados para consulta e auditoria", false);
  });
});
