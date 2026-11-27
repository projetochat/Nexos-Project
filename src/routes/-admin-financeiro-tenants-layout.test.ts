import { expectSourceContains } from "@/lib/testing/source-code-contract";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const indicatorSource = readFileSync(
  new URL("../components/indicator-card.tsx", import.meta.url),
  "utf8",
);
const financeSource = readFileSync(new URL("./admin.financeiro.tsx", import.meta.url), "utf8");
const tenantsSource = readFileSync(new URL("./admin.tenants.tsx", import.meta.url), "utf8");
const tenantDetailSource = readFileSync(
  new URL("./admin.tenants.$tenantId.tsx", import.meta.url),
  "utf8",
);

describe("Platform Financeiro", () => {
  it("usa o placeholder minúsculo nas datas mobile quando o período é Todos", () => {
    expect(
      financeSource.match(/mobilePlaceholder=\{period === "all" \? "dd\/mm\/aaaa" : undefined\}/g),
    ).toHaveLength(2);
  });

  it("mantém filtros, resumo e colunas financeiras solicitados", () => {
    for (const label of [
      "Nº da Fatura",
      "Situação",
      "Período",
      "Dt. Inicial",
      "Dt. Final",
      "Total de faturas",
      "Em aberto",
      "Pagas",
      "Vencidas",
      "Canceladas",
      "Vlr. Bruto",
      "Vlr. Líquido",
      "Vlr. Pago",
    ]) {
      expectSourceContains(financeSource, label);
    }
    expectSourceContains(financeSource, "min-w-[1260px] table-fixed");
    expectSourceContains(
      financeSource,
      '<DataTableHeaderCell className="px-4 py-3">Número</DataTableHeaderCell>',
    );
    expect(financeSource).toMatch(
      /<DataTableCell\s+className="truncate px-4 py-3 font-mono"\s+title=\{row.number\}/,
    );
    expect(financeSource).toMatch(
      /className="whitespace-nowrap px-2 py-3 text-right">\s*Vlr. Pago/,
    );
    expect(financeSource).toMatch(/className="whitespace-nowrap px-2 py-3 text-center">\s*Status/);
    expectSourceContains(financeSource, "<AdminContainer>");
    expectSourceContains(financeSource, "Possui Cupom", false);
    expectSourceContains(financeSource, "DASHBOARD_PERIOD_OPTIONS.map");
    expectSourceContains(financeSource, 'useState<FinancePeriod>("today")');
    expectSourceContains(financeSource, 'if (nextPeriod === "all")');
    expectSourceContains(financeSource, 'setStartDate("")');
    expectSourceContains(financeSource, 'setEndDate("")');
    expectSourceContains(financeSource, 'className="hidden md:block"');
    expect(financeSource.match(/className="grid grid-cols-2 gap-3 md:contents"/g)).toHaveLength(3);
    expectSourceContains(financeSource, '"xl:grid-cols-[repeat(8,minmax(0,1fr))_auto]"');
    expectSourceContains(financeSource, "data-platform-filter-grid");
    expectSourceContains(
      financeSource,
      'className="col-span-2 flex justify-end xl:col-span-1 xl:items-end"',
    );
    expect(financeSource.match(/<DashboardDateInput/g)?.length).toBeGreaterThanOrEqual(4);
    expect(financeSource.match(/formatPlatformCurrency\(/g)?.length).toBeGreaterThanOrEqual(7);
    expectSourceContains(financeSource, 'className="mt-3 grid grid-cols-2 gap-3 xl:grid-cols-5"');
    expectSourceContains(financeSource, "<IndicatorCard");
    expectSourceContains(financeSource, "icon={<Icon />}");
    expectSourceContains(indicatorSource, "grid h-8 w-8");
    expectSourceContains(indicatorSource, "[&_svg]:h-4 [&_svg]:w-4");
  });

  it("oferece visualização, edição, exclusão confirmada e os novos dados da fatura", () => {
    expectSourceContains(financeSource, 'label="Visualizar"');
    expectSourceContains(financeSource, 'label="Editar"');
    expectSourceContains(financeSource, 'title="Excluir fatura"');
    expectSourceContains(financeSource, "Tem cupom de desconto?");
    expectSourceContains(financeSource, "paidCents");
    expectSourceContains(financeSource, "released");
    expectSourceContains(financeSource, "released && paidCents < totalCents", false);
  });
});

describe("Platform Tenants", () => {
  it("preserva a consulta e oferece credenciais e configuração individual da tenant", () => {
    expectSourceContains(tenantsSource, "subtitle={recordCountLabel(data.total)}");
    expectSourceContains(tenantsSource, "Visualizar");
    expectSourceContains(tenantsSource, "Novo tenant", false);
    expectSourceContains(tenantsSource, "createTenant", false);
    expectSourceContains(tenantsSource, "terminateTenant", false);
    expectSourceContains(tenantsSource, "DASHBOARD_PERIOD_OPTIONS.map", false);
    expectSourceContains(tenantsSource, "<DashboardDateInput", false);
    expectSourceContains(tenantsSource, 'label="Período"', false);
    expectSourceContains(tenantsSource, 'label="Dt. Inicial"', false);
    expectSourceContains(tenantsSource, 'label="Dt. Final"', false);
    expectSourceContains(tenantsSource, "dateFrom:", false);
    expectSourceContains(tenantsSource, "dateTo:", false);
    expectSourceContains(
      tenantsSource,
      'className="col-span-2 min-w-0 md:col-span-1 xl:col-span-4"',
    );
    expectSourceContains(tenantsSource, '"xl:grid-cols-[repeat(6,minmax(0,1fr))_auto]"');
    expectSourceContains(tenantsSource, "data-platform-filter-grid");
    expectSourceContains(tenantsSource, '<Field label="Busca">');
    expect(tenantsSource.indexOf("Dt./Hora")).toBeLessThan(tenantsSource.indexOf('label="Status"'));
    expectSourceContains(tenantsSource, "tenant.responsibleEmail ?? client?.responsibleEmail");
    expect(tenantsSource).toMatch(
      /<DataTableHeaderCell\s+className="!px-4 py-3 font-medium"[^>]*>\s*<ColumnSortButton\s+label="Cliente"/,
    );
    expectSourceContains(
      tenantsSource,
      '<DataTableCell className="!px-4 py-3 font-medium">{client?.name ?? tenant.name}</DataTableCell>',
    );
    expectSourceContains(
      tenantsSource,
      '<DataTableCell className="font-medium">{tenant.slug}</DataTableCell>',
    );
    expectSourceContains(tenantsSource, "formatTenantTableDate(tenant.createdAt)");
    expectSourceContains(tenantsSource, 'day: "2-digit"');
    expectSourceContains(tenantsSource, 'month: "2-digit"');
    expectSourceContains(tenantsSource, 'year: "numeric"');
    expectSourceContains(tenantsSource, 'hour: "2-digit"');
    expectSourceContains(tenantsSource, 'minute: "2-digit"');
    expectSourceContains(tenantsSource, "Gerenciar credenciais do usuário administrador");
    expectSourceContains(
      tenantsSource,
      "Se o primeiro acesso ainda estiver pendente, esta senha será temporária",
    );
    expectSourceContains(tenantsSource, 'tenant.status === "ACTIVE"');
    expectSourceContains(tenantsSource, "updateTenantAdministratorCredentials");
    expectSourceContains(tenantsSource, "Configuração da Tenant");
    expectSourceContains(tenantsSource, "updateTenantConfiguration");
    // D-014: o usuário autorizou Chat opcional por tenant no Platform.
    expectSourceContains(tenantsSource, "Controla menu, permissões e operações do Chat.");
    expectSourceContains(tenantsSource, "checked={modules.chat}");
    expectSourceContains(
      tenantsSource,
      "Deixe vazio para herdar o limite atual do plano contratado",
    );
    expectSourceContains(tenantsSource, "hover:text-blue-600");
    expectSourceContains(tenantsSource, "hover:text-red-600");
  });

  it("abre um resumo somente leitura sem remover a navegação para os detalhes", () => {
    expectSourceContains(tenantsSource, "setSelectedTenant(tenant)");
    expectSourceContains(tenantsSource, 'title="Resumo da tenant"');
    expectSourceContains(tenantsSource, 'description="Consulta em modo somente leitura."');
    expectSourceContains(tenantsSource, "Ver detalhes completos");
    expectSourceContains(tenantsSource, 'to="/admin/tenants/$tenantId"');
  });

  it("não expõe mutações nem impersonação nos detalhes", () => {
    expectSourceContains(tenantDetailSource, "Consulta em modo somente leitura");
    expectSourceContains(tenantDetailSource, "suspendTenant", false);
    expectSourceContains(tenantDetailSource, "reactivateTenant", false);
    expectSourceContains(tenantDetailSource, "terminateTenant", false);
    expectSourceContains(tenantDetailSource, "startImpersonation", false);
  });
});
