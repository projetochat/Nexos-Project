import { DashboardGrid } from "@/components/trixus-library/dashboard-grid";
import { DashboardDrillScroll } from "@/components/trixus-library/dashboard-drill-scroll";
import { useDashboardDrillPages } from "@/hooks/use-dashboard-drill-pages";
import { ColumnSortButton } from "@/components/trixus-library/column-sort";
import {
  nextColumnSort,
  sortTableRecords,
  type ColumnSortState,
} from "@/components/trixus-library/column-sort-state";
import {
  DataTable,
  DataTableHead,
  DataTableRow,
  DataTableHeaderCell,
  DataTableBody,
  DataTableCell,
} from "@/components/trixus-library";
import { FilterPeriodDateFields, type FilterDateSelection } from "@/components/trixus-library";
import { datesForOperationalPeriod } from "@/lib/operational-filters";
import { isZeroIndicatorValue } from "@/lib/indicator-value";
import { ResponsiveIndicatorLabel } from "@/components/trixus-library";
import { FilterGrid } from "@/components/trixus-library";
import { RefreshButton, RefreshContent, useManualRefresh } from "@/components/trixus-library";
import { ClearFiltersButton } from "@/components/trixus-library";
import { DashboardEditorModal } from "@/components/dashboard-editor-modal";
import { DashboardComponentRenderer } from "@/components/dashboard-component-renderer";
import { dashboardColumnClass } from "@/lib/dashboard-components";
import {
  defaultTicketComponents,
  ticketComponentData,
  ticketGroupingOptions,
  ticketWidgetsFromComponents,
  TICKET_NATIVE_IDS,
} from "./dashboard-components";
import { DashboardSettingsButton } from "@/components/module-dashboard-settings";
import { usePresentedSession } from "@/lib/unified-session-runtime";
import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  Ban,
  CheckCircle2,
  Clock3,
  Code2,
  FileText,
  Headphones,
  Hourglass,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { PageContainer } from "@/components/app-shell";
import { Button, Card, Field, Modal, Select, SectionHeader } from "@/components/trixus-library";
import { SearchableSelect } from "@/components/searchable-select";
import { crmApi, organizationApi, type ApiTicketCategory, ticketApi } from "@/lib/trixus-api";
import { assertTicketWorkspaceScope, useTicketWorkspaceScope } from "./session-boundary";
import {
  TICKET_DASHBOARD_CATEGORIES,
  TICKET_DASHBOARD_WIDGET_DEFINITIONS,
  ticketDashboardMetrics,
  ticketDashboardDateRange,
} from "./dashboard-model";
export function TicketsDashboard({ navigation }: { navigation: React.ReactNode }) {
  const scope = useTicketWorkspaceScope();
  return <TicketsDashboardWorkspace key={scope} scope={scope} navigation={navigation} />;
}
function TicketsDashboardWorkspace({
  scope,
  navigation,
}: {
  scope: string;
  navigation: React.ReactNode;
}) {
  const [dateSelection, setDateSelection] = React.useState<FilterDateSelection>(() => ({
    period: "today",
    ...datesForOperationalPeriod("today"),
  }));
  const dateRange = ticketDashboardDateRange(dateSelection.start, dateSelection.end);
  const [category, setCategory] = React.useState<ApiTicketCategory | "">("");
  const [customerId, setCustomerId] = React.useState("");
  const [customerSearch, setCustomerSearch] = React.useState("");
  const [customerPage, setCustomerPage] = React.useState(1);
  const [originBranchId, setOriginBranchId] = React.useState("");
  const [departmentId, setDepartmentId] = React.useState("");
  const customers = useQuery({
    queryKey: ["tickets", "dashboard-customers", scope, customerSearch, customerPage],
    queryFn: async () => {
      const result = await crmApi.listCustomers({
        q: customerSearch || undefined,
        page: customerPage,
        pageSize: 25,
      });
      assertTicketWorkspaceScope(scope);
      return result;
    },
  });
  const branches = useQuery({
    queryKey: ["tickets", "dashboard-branches", scope, customerId],
    enabled: !!customerId,
    queryFn: async () => {
      const result = await crmApi.listCustomerBranches(customerId);
      assertTicketWorkspaceScope(scope);
      return result;
    },
  });
  const departments = useQuery({
    queryKey: ["tickets", "dashboard-departments", scope],
    queryFn: async () => {
      const result = await organizationApi.listDepartments();
      assertTicketWorkspaceScope(scope);
      return result;
    },
  });

  const queryClient = useQueryClient();
  const manualRefresh = useManualRefresh();
  const canReadTickets = usePresentedSession(
    (state) => state.user?.permissions?.includes("tickets.read") === true,
  );
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  const [editingRevision, setEditingRevision] = React.useState(0);
  const configurationKey = ["tickets", "dashboard-configuration", scope];
  const configuration = useQuery({
    queryKey: configurationKey,
    queryFn: async () => {
      const value = await ticketApi.dashboardConfiguration();
      assertTicketWorkspaceScope(scope);
      return value;
    },
  });
  const query = useQuery({
    queryKey: [
      "tickets",
      "dashboard",
      scope,
      dateSelection.start,
      dateSelection.end,
      category,
      customerId,
      originBranchId,
      departmentId,
    ],
    enabled: Boolean(dateRange),
    staleTime: 30_000,
    queryFn: async () => {
      if (!dateRange) throw new Error("Informe um intervalo de datas válido.");
      const value = await ticketApi.dashboard({
        ...dateRange,
        category: category || undefined,
        customerId: customerId || undefined,
        originBranchId: originBranchId || undefined,
        departmentId: departmentId || undefined,
      });
      assertTicketWorkspaceScope(scope);
      return {
        ...value,
        categories: TICKET_DASHBOARD_CATEGORIES.map(
          (category) => value.categories.find((item) => item.category === category.id)!,
        ),
      };
    },
  });
  const detailActor = usePresentedSession((state) => state.user);
  const detailScope = JSON.stringify([scope, detailActor?.roleKey, detailActor?.permissions]);
  const [drill, setDrill] = React.useState<{
    group: string;
    segment: string;
    title: string;
    componentId: string;
    inline: boolean;
    page: number;
  } | null>(null);
  React.useEffect(() => setDrill(null), [detailScope]);
  const details = useDashboardDrillPages({
    queryKey: [
      "tickets",
      "dashboard-detail",
      detailScope,
      dateRange,
      category,
      customerId,
      originBranchId,
      departmentId,
      drill,
    ],
    enabled: !!drill && !!query.data?.drillDownSupported && canReadTickets && !!dateRange,
    queryFn: async ({ page }) => {
      const result = await ticketApi.dashboardDetails({
        ...dateRange!,
        category: category || undefined,
        customerId: customerId || undefined,
        originBranchId: originBranchId || undefined,
        departmentId: departmentId || undefined,
        drillGroup: drill!.group,
        drillSegment: drill!.segment,
        page,
      });
      assertTicketWorkspaceScope(scope);
      return result;
    },
  });
  const detailContent = () =>
    !canReadTickets ? (
      <p role="alert">Acesso ao detalhamento indisponível.</p>
    ) : (
      <>
        {details.isPending ? (
          <p>Carregando…</p>
        ) : details.isError || !details.data ? (
          <p role="alert">Não foi possível carregar o detalhamento.</p>
        ) : (
          <>
            <p className="mb-3 text-xs text-muted-foreground">{details.data.total} chamados</p>
            <DashboardDrillScroll {...details}>
              <ul className="divide-y divide-border">
                {details.data.items.map((ticket) => (
                  <li key={ticket.id}>
                    <Link
                      to="/chamados"
                      search={{
                        ticketId: ticket.id,
                        conversationId: undefined,
                        aiExecutionId: undefined,
                      }}
                      className="block py-2 text-sm hover:text-primary"
                    >
                      {ticket.protocol} · {ticket.title}
                    </Link>
                  </li>
                ))}
              </ul>
            </DashboardDrillScroll>
          </>
        )}
      </>
    );
  const visible = (id: string) => configuration.data?.widgets[id] !== false;
  const data = query.data;
  const [recentSort, setRecentSort] = React.useState<ColumnSortState>(null);
  const sortedRecent = sortTableRecords(data?.recent.items ?? [], recentSort, (ticket, field) =>
    field === "title"
      ? ticket.title
      : field === "department"
        ? (ticket.department?.name ?? "Sem departamento")
        : field === "createdAt"
          ? ticket.createdAt
          : ticket.protocol,
  );
  const metrics = data ? ticketDashboardMetrics(data.summary, data.categories[1]) : null;
  const rows = metrics
    ? [
        { id: "total", label: "Total", value: metrics.total, icon: FileText, tone: "blue" },
        { id: "open", label: "Abertos", value: metrics.open, icon: Clock3, tone: "blue" },
        {
          id: "inProgress",
          label: "Em atendimento",
          value: metrics.inProgress,
          icon: Headphones,
          tone: "blue",
        },
        {
          id: "awaitingValidation",
          label: "Aguardando validação",
          value: metrics.awaitingValidation,
          icon: Hourglass,
          tone: "amber",
        },
        {
          id: "completed",
          label: "Concluídos",
          value: metrics.completed,
          icon: CheckCircle2,
          tone: "green",
        },
        {
          id: "devAwaitingApproval",
          label: "DEV aguardando aprovação",
          value: metrics.devAwaitingApproval,
          icon: Code2,
          tone: "purple",
        },
        {
          id: "rejected",
          label: "Reprovados",
          value: metrics.rejected,
          icon: XCircle,
          tone: "red",
        },
        { id: "canceled", label: "Cancelados", value: metrics.canceled, icon: Ban, tone: "red" },
      ]
    : [];
  const tones: Record<string, string> = {
    blue: "bg-blue-50 text-blue-600 dark:bg-blue-950/40 dark:text-blue-400",
    amber: "bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400",
    green: "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400",
    purple: "bg-violet-50 text-violet-600 dark:bg-violet-950/40 dark:text-violet-400",
    red: "bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-400",
  };
  const renderRecent = (title: string) =>
    data ? (
      <Card className="mt-3 overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-border p-5">
          <h2 className="font-semibold">{title}</h2>
          {canReadTickets && (
            <Link
              to="/chamados"
              search={{
                conversationId: undefined,
                ticketId: undefined,
                aiExecutionId: undefined,
              }}
              className="text-sm text-primary hover:underline"
            >
              Ver chamados
            </Link>
          )}
        </div>
        <div className="overflow-x-auto">
          <DataTable className="w-full text-left text-sm">
            <DataTableHead className="bg-surface-2 text-muted-foreground">
              <DataTableRow>
                <DataTableHeaderCell
                  aria-sort={
                    recentSort?.field === "protocol"
                      ? recentSort.direction === "asc"
                        ? "ascending"
                        : "descending"
                      : "none"
                  }
                  className="px-5 py-3 font-medium"
                >
                  <ColumnSortButton
                    label="Chamado"
                    direction={recentSort?.field === "protocol" ? recentSort.direction : undefined}
                    onClick={() =>
                      setRecentSort((previous) => nextColumnSort(previous, "protocol"))
                    }
                  />
                </DataTableHeaderCell>
                <DataTableHeaderCell
                  aria-sort={
                    recentSort?.field === "title"
                      ? recentSort.direction === "asc"
                        ? "ascending"
                        : "descending"
                      : "none"
                  }
                  className="px-5 py-3 font-medium"
                >
                  <ColumnSortButton
                    label="Descrição"
                    direction={recentSort?.field === "title" ? recentSort.direction : undefined}
                    onClick={() => setRecentSort((previous) => nextColumnSort(previous, "title"))}
                  />
                </DataTableHeaderCell>
                <DataTableHeaderCell
                  aria-sort={
                    recentSort?.field === "department"
                      ? recentSort.direction === "asc"
                        ? "ascending"
                        : "descending"
                      : "none"
                  }
                  className="px-5 py-3 font-medium"
                >
                  <ColumnSortButton
                    label="Departamento"
                    direction={
                      recentSort?.field === "department" ? recentSort.direction : undefined
                    }
                    onClick={() =>
                      setRecentSort((previous) => nextColumnSort(previous, "department"))
                    }
                  />
                </DataTableHeaderCell>
                <DataTableHeaderCell
                  aria-sort={
                    recentSort?.field === "createdAt"
                      ? recentSort.direction === "asc"
                        ? "ascending"
                        : "descending"
                      : "none"
                  }
                  className="px-5 py-3 font-medium"
                >
                  <ColumnSortButton
                    label="Criação"
                    direction={recentSort?.field === "createdAt" ? recentSort.direction : undefined}
                    onClick={() =>
                      setRecentSort((previous) => nextColumnSort(previous, "createdAt"))
                    }
                  />
                </DataTableHeaderCell>
              </DataTableRow>
            </DataTableHead>
            <DataTableBody>
              {sortedRecent.map((ticket) => (
                <DataTableRow key={ticket.id} className="border-t border-border">
                  <DataTableCell className="whitespace-nowrap px-5 py-3">
                    {canReadTickets ? (
                      <Link
                        to="/chamados"
                        search={{
                          ticketId: ticket.id,
                          conversationId: undefined,
                          aiExecutionId: undefined,
                        }}
                        className="font-medium text-primary hover:underline"
                      >
                        {ticket.protocol}
                      </Link>
                    ) : (
                      ticket.protocol
                    )}
                  </DataTableCell>
                  <DataTableCell className="max-w-xs truncate px-5 py-3">
                    {ticket.title}
                  </DataTableCell>
                  <DataTableCell className="px-5 py-3">
                    {ticket.department?.name ?? "Sem departamento"}
                  </DataTableCell>
                  <DataTableCell className="whitespace-nowrap px-5 py-3">
                    {new Date(ticket.createdAt).toLocaleDateString("pt-BR")}
                  </DataTableCell>
                </DataTableRow>
              ))}
              {data.recent.items.length === 0 && (
                <DataTableRow>
                  <DataTableCell
                    colSpan={4}
                    className="px-5 py-6 text-center text-muted-foreground"
                  >
                    Nenhum chamado neste período.
                  </DataTableCell>
                </DataTableRow>
              )}
            </DataTableBody>
          </DataTable>
        </div>
      </Card>
    ) : null;
  const editorComponents =
    configuration.data?.components ?? defaultTicketComponents(configuration.data?.widgets);
  return (
    <PageContainer className="ticket-dashboard-mobile-density max-w-none">
      <SectionHeader
        title="Dashboards"
        unwrapTitle
        actions={
          <div className="flex gap-2">
            <RefreshButton
              refresh={manualRefresh}
              fetching={query.isFetching}
              onRefresh={() => query.refetch({ throwOnError: true })}
            />
            {configuration.data?.canConfigure && (
              <DashboardSettingsButton
                onClick={() => {
                  setEditingRevision(configuration.data!.revision);
                  setSettingsOpen(true);
                }}
              />
            )}
          </div>
        }
      />
      {navigation}
      <Card className="mb-3 p-4">
        <FilterGrid className="flex flex-wrap items-end gap-3">
          <Field label="Tipo">
            <Select
              value={category}
              onChange={(event) => setCategory(event.target.value as ApiTicketCategory | "")}
            >
              <option value="">Todos</option>
              {TICKET_DASHBOARD_CATEGORIES.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field asLabel={false} label="Cliente">
            <SearchableSelect
              label="Cliente"
              value={customerId}
              query={customerSearch}
              onQuery={(value) => {
                setCustomerSearch(value);
                setCustomerPage(1);
              }}
              onChange={(id) => {
                setCustomerId(id);
                setOriginBranchId("");
              }}
              options={[
                { id: "", name: "Todos" },
                ...(customers.data?.items ?? []).map((item) => ({ id: item.id, name: item.nome })),
              ]}
              loading={customers.isFetching}
              error={customers.isError ? "Não foi possível carregar os clientes." : undefined}
              placeholder="Todos"
              footer={
                <div className="flex justify-between p-1">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={customerPage === 1}
                    onClick={() => setCustomerPage((page) => page - 1)}
                  >
                    Anterior
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={(customers.data?.items.length ?? 0) < 25}
                    onClick={() => setCustomerPage((page) => page + 1)}
                  >
                    Próxima
                  </Button>
                </div>
              }
            />
          </Field>
          <Field label="Filial">
            <Select
              value={originBranchId}
              disabled={!customerId || branches.isFetching || branches.isError}
              onChange={(event) => setOriginBranchId(event.target.value)}
            >
              <option value="">{branches.isError ? "Não foi possível carregar" : "Todas"}</option>
              {branches.data?.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Departamento">
            <Select
              value={departmentId}
              disabled={departments.isError}
              onChange={(event) => setDepartmentId(event.target.value)}
            >
              <option value="">
                {departments.isError ? "Não foi possível carregar" : "Todos"}
              </option>
              {departments.data?.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </Select>
          </Field>
          <FilterPeriodDateFields {...dateSelection} onChange={setDateSelection} />
          {(category ||
            customerId ||
            originBranchId ||
            departmentId ||
            dateSelection.period !== "today") && (
            <ClearFiltersButton
              onClick={() => {
                setCategory("");
                setCustomerId("");
                setCustomerSearch("");
                setOriginBranchId("");
                setDepartmentId("");
                setDateSelection({ period: "today", ...datesForOperationalPeriod("today") });
              }}
            />
          )}
        </FilterGrid>
      </Card>
      <RefreshContent refreshing={manualRefresh.refreshing}>
        {query.isPending || configuration.isPending ? (
          <div
            data-card-grid
            role="status"
            className="grid grid-cols-2 gap-3 xl:grid-cols-4"
            aria-label="Carregando indicadores de chamados"
          >
            {Array.from({ length: 8 }, (_, i) => (
              <Card key={i} className="h-24 animate-pulse bg-surface-2">
                {null}
              </Card>
            ))}
          </div>
        ) : query.isError || configuration.isError ? (
          <div role="alert">
            <Card className="p-6">
              <p>Não foi possível carregar os indicadores de chamados.</p>
              <Button
                variant="secondary"
                className="mt-3"
                onClick={() => {
                  void query.refetch();
                  void configuration.refetch();
                }}
              >
                Tentar novamente
              </Button>
            </Card>
          </div>
        ) : (
          data &&
          metrics &&
          (configuration.data?.components ? (
            <DashboardGrid cardLayout="widgets-four">
              {configuration.data.components
                .filter((component) => component.visible)
                .map((component) => (
                  <div
                    key={component.id}
                    className={dashboardColumnClass(component.columns)}
                    data-dashboard-columns={component.columns}
                    data-dashboard-visualization={component.visualization}
                  >
                    {component.groupBy === "recent" && component.visualization === "table" ? (
                      renderRecent(component.title)
                    ) : (
                      <DashboardComponentRenderer
                        title={component.title}
                        visualization={component.visualization}
                        columns={component.columns}
                        valueMode={component.valueMode}
                        labelAngle={component.labelAngle}
                        data={ticketComponentData(component, data)}
                        onDrillDown={
                          data.drillDownSupported &&
                          canReadTickets &&
                          component.visualization !== "cards" &&
                          component.visualization !== "line" &&
                          ["byStatus", "byCategory", "completion"].includes(component.groupBy)
                            ? (item, context) => {
                                if (item.id)
                                  setDrill({
                                    group: component.groupBy,
                                    segment: item.id,
                                    title: `${component.title} — ${item.nome}`,
                                    componentId: component.id,
                                    inline: !!context?.maximized,
                                    page: 1,
                                  });
                              }
                            : undefined
                        }
                        drillDown={
                          drill?.inline && drill.componentId === component.id ? (
                            <>
                              <Button variant="outline" onClick={() => setDrill(null)}>
                                Voltar ao gráfico
                              </Button>
                              <h2 className="my-3 text-sm font-medium">{drill.title}</h2>
                              {detailContent()}
                            </>
                          ) : undefined
                        }
                        onDrillDownClose={() => setDrill(null)}
                      />
                    )}
                  </div>
                ))}
            </DashboardGrid>
          ) : (
            <>
              <div data-card-grid className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {rows
                  .filter((row) => visible(row.id))
                  .map((row) => (
                    <Card
                      key={row.label}
                      className="mobile-indicator-card flex items-center gap-3 p-4"
                    >
                      <span data-indicator-icon className={`rounded-xl p-3 ${tones[row.tone]}`}>
                        <row.icon className="h-6 w-6" />
                      </span>
                      <div data-indicator-body className="min-w-0">
                        <p
                          data-indicator-title
                          className="text-xs uppercase tracking-widest text-muted-foreground"
                        >
                          <ResponsiveIndicatorLabel label={row.label} />
                        </p>
                        <p
                          data-indicator-value
                          data-indicator-zero={isZeroIndicatorValue(row.value) || undefined}
                          className="mt-3 text-2xl font-semibold tabular-nums"
                        >
                          {row.value.toLocaleString("pt-BR")}
                        </p>
                      </div>
                    </Card>
                  ))}
              </div>
              <p className="my-3 text-right text-xs text-muted-foreground">
                DEV aguardando aprovação também integra o total de chamados.
              </p>
              {metrics.total === 0 && (
                <Card className="mb-3 p-6 text-sm text-muted-foreground">
                  Nenhum chamado criado neste período. Selecione outro período para consultar os
                  indicadores.
                </Card>
              )}
              <div className="grid gap-3 lg:grid-cols-3">
                {visible("byStatus") && (
                  <Bars
                    title="Chamados por situação"
                    onSelect={
                      data.drillDownSupported && canReadTickets
                        ? (segment, label) =>
                            setDrill({
                              group: "byStatus",
                              segment,
                              title: `Chamados por situação — ${label}`,
                              componentId: "byStatus",
                              inline: false,
                              page: 1,
                            })
                        : undefined
                    }
                    items={[
                      { id: "open", label: "Abertos", count: metrics.open },
                      { id: "inProgress", label: "Em atendimento", count: metrics.inProgress },
                      {
                        id: "awaitingApproval",
                        label: "Aguardando aprovação",
                        count: metrics.awaitingApproval,
                      },
                      {
                        id: "awaitingValidation",
                        label: "Aguardando validação",
                        count: metrics.awaitingValidation,
                      },
                      { id: "completed", label: "Concluídos", count: metrics.completed },
                      { id: "rejected", label: "Reprovados", count: metrics.rejected },
                      { id: "canceled", label: "Cancelados", count: metrics.canceled },
                    ]}
                  />
                )}
                {visible("byCategory") && (
                  <Bars
                    title="Suporte × DEV e demais tipos"
                    onSelect={
                      data.drillDownSupported && canReadTickets
                        ? (segment, label) =>
                            setDrill({
                              group: "byCategory",
                              segment,
                              title: `Chamados por categoria — ${label}`,
                              componentId: "byCategory",
                              inline: false,
                              page: 1,
                            })
                        : undefined
                    }
                    items={TICKET_DASHBOARD_CATEGORIES.map((category, i) => ({
                      id: category.id,
                      label: category.label,
                      count: data.categories[i].total,
                    }))}
                  />
                )}
                {visible("completion") && (
                  <Card className="p-5">
                    <h2 className="mb-5 font-semibold">Conclusão de chamados</h2>
                    <div className="text-4xl font-semibold text-emerald-600">
                      {Math.round(metrics.total ? (metrics.completed / metrics.total) * 100 : 0)}%
                    </div>
                    <p className="mt-2 text-sm text-muted-foreground">
                      {metrics.completed} de {metrics.total} chamados concluídos
                    </p>
                    <div className="mt-5 h-3 overflow-hidden rounded-full bg-surface-2">
                      <div
                        className="h-full rounded-full bg-emerald-500"
                        style={{
                          width: `${metrics.total ? (metrics.completed / metrics.total) * 100 : 0}%`,
                        }}
                      />
                    </div>
                    <p className="mt-3 text-xs text-muted-foreground">
                      Situação atual dos chamados abertos no período. Reprovados reúne as recusas
                      registradas pelo fluxo existente.
                    </p>
                  </Card>
                )}
              </div>
              {visible("recent") && renderRecent("Chamados recentes")}
            </>
          ))
        )}
      </RefreshContent>
      <Modal
        open={!!drill && !drill.inline}
        onClose={() => setDrill(null)}
        title={drill?.title ?? "Detalhamento"}
        size="lg"
        className="!max-h-[70dvh] [&>div:nth-child(2)]:flex [&>div:nth-child(2)]:flex-col [&>div:nth-child(2)]:overflow-hidden [&_[role=region]]:min-h-0"
      >
        {detailContent()}
      </Modal>
      {configuration.data?.canConfigure && (
        <DashboardEditorModal
          title="Config. Dashboard - Chamados"
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          components={editorComponents}
          customFields={[]}
          resolveData={(component) => ticketComponentData(component, data)}
          sourceOptions={[{ value: "records", label: "Chamados" }]}
          groupingOptions={ticketGroupingOptions}
          createComponent={() => ({
            ...defaultTicketComponents()[0],
            id: crypto.randomUUID(),
            title: "Novo componente",
          })}
          nativeComponentIds={TICKET_NATIVE_IDS}
          restoreComponents={() => defaultTicketComponents()}
          onChange={() => {}}
          onSave={async (components) => {
            if (!components.some((component) => component.visible))
              throw new Error("Mantenha ao menos um componente visível.");
            assertTicketWorkspaceScope(scope);
            const result = await ticketApi
              .saveDashboardConfiguration(
                ticketWidgetsFromComponents(components),
                editingRevision,
                components,
              )
              .catch(async (error) => {
                await configuration.refetch();
                throw error;
              });
            assertTicketWorkspaceScope(scope);
            queryClient.setQueryData(configurationKey, result);
          }}
        />
      )}
    </PageContainer>
  );
}
function Bars({
  title,
  items,
  onSelect,
}: {
  title: string;
  items: { id?: string; label: string; count: number }[];
  onSelect?: (id: string, label: string) => void;
}) {
  const max = Math.max(1, ...items.map((x) => x.count));
  return (
    <Card className="p-5">
      <h2 className="mb-5 font-semibold">{title}</h2>
      <div className="space-y-3">
        {items.map((item, i) => (
          <div key={item.label}>
            <div className="mb-1 flex justify-between gap-3 text-sm">
              {onSelect && item.id && item.count > 0 ? (
                <button
                  type="button"
                  className="text-left text-muted-foreground hover:text-primary"
                  onClick={() => onSelect(item.id!, item.label)}
                >
                  {item.label}
                </button>
              ) : (
                <span className="text-muted-foreground">{item.label}</span>
              )}
              <span className="font-medium tabular-nums">{item.count.toLocaleString("pt-BR")}</span>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-surface-2">
              <div
                className={`h-full rounded-full ${i === 1 ? "bg-violet-500" : "bg-primary"}`}
                style={{ width: `${(item.count / max) * 100}%` }}
              />
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}
