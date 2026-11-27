import { RecordActionGroup } from "@/components/trixus-library/record-action-group";
import { LISTING_PERIOD_OPTIONS } from "@/lib/listing-period";
import { ColumnSortButton } from "@/components/trixus-library/column-sort";
import {
  columnSortAria,
  nextColumnSort,
  sortTableRecords,
  type ColumnSortState,
} from "@/components/trixus-library/column-sort-state";
import { loadPlatformPages } from "@/lib/load-platform-pages";
import { filterSubscriptionListing } from "@/lib/subscription-listing-filter";
import { subscriptionBillingDisplay } from "@/lib/subscription-billing-display";
import { CatalogIcon } from "@/components/catalog-icon-picker";
import { RecordCard } from "@/components/trixus-library";
import { PANEL_SECTION_GAP } from "@/components/trixus-library";
import { PresentationToggleButton } from "@/components/trixus-library";
import {
  DataTable,
  DataTableHead,
  DataTableRow,
  DataTableHeaderCell,
  DataTableBody,
  DataTableCell,
} from "@/components/trixus-library";
import { RefreshContent, useManualRefresh } from "@/components/trixus-library";
import { RecordActionsHeader } from "@/components/trixus-library";
import { FilterGrid } from "@/components/trixus-library";
import { DASHBOARD_PERIOD_OPTIONS, datesForOperationalPeriod } from "@/lib/operational-filters";
import type { OperationalPeriod } from "@/lib/trixus-api";
import { ExportExcelButton } from "@/components/trixus-library";
import { IndicatorCard } from "@/components/trixus-library";
import { SearchableSelect } from "@/components/searchable-select";
import { captureUnifiedSessionRequestGuard } from "@/lib/unified-session-runtime";
import { redirect as rootScreenRedirect } from "@tanstack/react-router";
import { CentralAction } from "@/components/central-action";
import * as React from "react";
import { createPortal } from "react-dom";
import { createFileRoute } from "@tanstack/react-router";
import {
  Trash2,
  Ban,
  CircleCheck,
  ClipboardList,
  CreditCard,
  DollarSign,
  Eye,
  LayoutGrid,
  List,
  MoreVertical,
  Pause,
  Play,
  Plus,
  Timer,
  Hourglass,
  Mail,
  Phone,
  UserRound,
  Building2,
  CalendarDays,
} from "lucide-react";
import { toast } from "sonner";
import { AdminContainer } from "@/components/admin-shell";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  SearchInput,
  SectionHeader,
  Select,
  Textarea,
} from "@/components/trixus-library";
import { Modal, ConfirmDialog } from "@/components/trixus-library";
import { DateInput as DashboardDateInput } from "@/components/trixus-library";
import { ClearFiltersButton } from "@/components/trixus-library";
import { GridPaginationFooter } from "@/components/trixus-library";
import { Switch } from "@/components/ui/switch";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  formatPlatformCurrency,
  formatPlatformMoneyInput,
  maskPlatformMoney,
  parsePlatformMoneyToCents,
} from "@/lib/platform-field-formats";
import {
  apiErrorMessageWithRequestId,
  platformApi,
  type PlatformClient,
  type PlatformRootCustomerOption,
  type PlatformPlan,
  type PlatformSubscription,
  type PlatformSubscriptionDetail,
} from "@/lib/trixus-api";
import { requiredFieldClassName, showRequiredFieldsToast } from "@/lib/required-fields";

export const Route = createFileRoute("/admin/assinaturas")({
  beforeLoad: ({ search }) => {
    throw rootScreenRedirect({ to: "/assinaturas", search: search as never, replace: true });
  },
  head: () => ({ meta: [{ title: "Trixus | App" }] }),
  component: AssinaturasAdmin,
});

type FlowStatus =
  | "TRIALING"
  | "DRAFT"
  | "PENDING_FINANCE"
  | "FINANCE_RELEASED"
  | "ACTIVE"
  | "SUSPENDED"
  | "CANCELLED";
type Period = OperationalPeriod | "all";

const statusFilterOptions: Array<{ status: FlowStatus; label: string }> = [
  { status: "TRIALING", label: "Trial" },
  { status: "DRAFT", label: "Em cadastro" },
  { status: "PENDING_FINANCE", label: "Aguardando financeiro" },
  { status: "FINANCE_RELEASED", label: "Financeiro liberado" },
  { status: "ACTIVE", label: "Ativo" },
  { status: "SUSPENDED", label: "Suspensa" },
  { status: "CANCELLED", label: "Canceladas" },
];

const statusCards: Array<{
  key: string;
  statuses: FlowStatus[];
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  color: string;
}> = [
  {
    key: "trial",
    statuses: ["TRIALING"],
    label: "Trial",
    icon: Timer,
    color: "text-warning bg-warning/10",
  },
  {
    key: "in-progress",
    statuses: ["DRAFT"],
    label: "Em cadastro",
    icon: ClipboardList,
    color: "text-info bg-info/10",
  },
  {
    key: "pending-finance",
    statuses: ["PENDING_FINANCE"],
    label: "Aguardando financeiro",
    icon: Hourglass,
    color: "text-violet-600 bg-violet-50",
  },
  {
    key: "finance-released",
    statuses: ["FINANCE_RELEASED"],
    label: "Financeiro liberado",
    icon: CreditCard,
    color: "text-success bg-success/10",
  },
  {
    key: "active",
    statuses: ["ACTIVE"],
    label: "Ativo",
    icon: CircleCheck,
    color: "text-success bg-success/10",
  },
  {
    key: "suspended",
    statuses: ["SUSPENDED"],
    label: "Suspensa",
    icon: Pause,
    color: "text-destructive bg-destructive/10",
  },
  {
    key: "cancelled",
    statuses: ["CANCELLED"],
    label: "Canceladas",
    icon: Ban,
    color: "text-destructive bg-destructive/10",
  },
];

export function AssinaturasAdmin() {
  const manualRefresh = useManualRefresh();
  const isMobile = useIsMobile();
  const [viewMode, setViewMode] = React.useState<"cards" | "list">("cards");
  const viewModeTouched = React.useRef(false);
  const [rows, setRows] = React.useState<PlatformSubscription[]>([]);
  const [plans, setPlans] = React.useState<PlatformPlan[]>([]);
  const [clients, setClients] = React.useState<Array<NonNullable<PlatformSubscription["client"]>>>(
    [],
  );
  const [error, setError] = React.useState<string | null>(null);
  const [exportLoads, setExportLoads] = React.useState(0);
  const [hasLoaded, setHasLoaded] = React.useState(false);
  const [deleting, setDeleting] = React.useState<PlatformSubscription | null>(null);
  const [creating, setCreating] = React.useState(false);
  const [dialog, setDialog] = React.useState<{
    kind: "suspend" | "cancel";
    row: PlatformSubscription;
  } | null>(null);
  const [activationTarget, setActivationTarget] = React.useState<PlatformSubscription | null>(null);
  const [detailTarget, setDetailTarget] = React.useState<PlatformSubscription | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [q, setQ] = React.useState("");
  const [city, setCity] = React.useState("");
  const [uf, setUf] = React.useState("");
  const [status, setStatus] = React.useState("");
  const [period, setPeriod] = React.useState<Period>("month");
  const [start, setStart] = React.useState("");
  const [end, setEnd] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(25);

  React.useEffect(() => {
    if (isMobile) {
      setViewMode("cards");
      return;
    }
    if (!viewModeTouched.current) setViewMode("list");
  }, [isMobile]);

  const load = React.useCallback((propagate = false) => {
    setExportLoads((n) => n + 1);
    setError(null);
    return Promise.all([
      loadPlatformPages((params) => platformApi.subscriptions(params)),
      loadPlatformPages((params) => platformApi.plans(params)),
    ])
      .then(([subscriptions, planList]) => {
        setRows(subscriptions);
        setPlans(planList);
        setClients([
          ...new Map(
            subscriptions.flatMap((row) =>
              row.client ? [[row.client.id, row.client] as const] : [],
            ),
          ).values(),
        ]);
      })
      .catch((loadError) => {
        setError((loadError as Error).message);
        if (propagate) throw loadError;
      })
      .finally(() => {
        setHasLoaded(true);
        setExportLoads((n) => Math.max(0, n - 1));
      });
  }, []);
  React.useEffect(() => void load(), [load]);

  const plansById = React.useMemo(() => new Map(plans.map((item) => [item.id, item])), [plans]);
  const clientsById = React.useMemo(
    () => new Map(clients.map((item) => [item.id, item])),
    [clients],
  );
  const cities = React.useMemo(
    () => [...new Set(clients.map((item) => item.city).filter(Boolean))].sort(),
    [clients],
  );
  const states = React.useMemo(
    () => [...new Set(clients.map((item) => item.state).filter(Boolean))].sort(),
    [clients],
  );
  const range = React.useMemo(() => periodRange(period, start, end), [end, period, start]);
  const [columnSort, setColumnSort] = React.useState<ColumnSortState>(null);
  const toggleColumnSort = (field: string) => {
    setColumnSort((previous) => nextColumnSort(previous, field));
    setPage(1);
  };
  const filtered = sortTableRecords(
    filterSubscriptionListing(
      rows,
      { status, city, uf, query: q, ...range },
      (row) => getClient(row, clientsById),
      normalizeSubscriptionStatus,
    ),
    columnSort,
    (row, field) => {
      const client = getClient(row, clientsById),
        billing = subscriptionBillingDisplay(row);
      switch (field) {
        case "client":
          return client.name;
        case "responsible":
          return client.responsibleName;
        case "plan":
          return billing.planName;
        case "type":
          return billing.periodLabel;
        case "gross":
          return billing.grossCents;
        case "discount":
          return row.discountCents ?? 0;
        case "net":
          return Math.max(0, billing.grossCents - (row.discountCents ?? 0));
        case "date":
          return row.startsAt ?? row.currentPeriodStart;
        default:
          return row.status;
      }
    },
  );
  const counts = new Map(statusCards.map((item) => [item.key, 0]));
  filtered.forEach((row) => {
    const card = statusCards.find((item) =>
      item.statuses.includes(normalizeSubscriptionStatus(row.status)),
    );
    if (card) counts.set(card.key, (counts.get(card.key) ?? 0) + 1);
  });
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const pageSafe = Math.min(page, totalPages);
  const visibleRows = filtered.slice((pageSafe - 1) * pageSize, pageSafe * pageSize);
  const hasActiveFilters = Boolean(q || city || uf || status || period !== "month");

  function clearFilters() {
    setQ("");
    setCity("");
    setUf("");
    setStatus("");
    setPeriod("month");
    setStart("");
    setEnd("");
    setPage(1);
  }

  React.useEffect(() => {
    setPage(1);
  }, [q, city, uf, status, period, start, end, pageSize]);

  React.useEffect(() => {
    if (page !== pageSafe) setPage(pageSafe);
  }, [page, pageSafe]);

  async function immediate(row: PlatformSubscription, kind: "finance" | "activate") {
    const message = validateImmediateAction(
      kind === "activate" ? activationStatus(row) : normalizeSubscriptionStatus(row.status),
      kind,
    );
    if (message) {
      toast.error(message);
      return false;
    }
    const handler =
      kind === "finance"
        ? platformApi.generateSubscriptionFinance
        : platformApi.activateSubscription;
    setBusyId(row.id);
    try {
      await handler(row.id);
      toast.success(
        kind === "finance"
          ? "Financeiro gerado."
          : normalizeSubscriptionStatus(row.status) === "CANCELLED"
            ? "Assinatura reativada com uma nova Tenant."
            : normalizeSubscriptionStatus(row.status) === "SUSPENDED"
              ? "Assinatura reativada."
              : "Assinatura ativada.",
      );
      load();
      return true;
    } catch (actionError) {
      toast.error(apiErrorMessageWithRequestId(actionError));
      return false;
    } finally {
      setBusyId(null);
    }
  }

  const paginationFooter = (
    <GridPaginationFooter
      visible={visibleRows.length}
      total={filtered.length}
      page={pageSafe}
      totalPages={totalPages}
      pageSize={pageSize}
      onPage={(nextPage) => setPage(nextPage)}
      onPageSize={(nextPageSize) => setPageSize(nextPageSize)}
      ariaLabelPrefix="assinaturas"
    />
  );

  return (
    <AdminContainer>
      <SectionHeader
        title="Assinaturas"
        subtitle={`${filtered.length} ${filtered.length === 1 ? "registro" : "registros"}.`}
        actions={
          <>
            <CentralAction permission="platform.subscriptions.create">
              <Button variant="primary" size="sm" onClick={() => setCreating(true)}>
                <Plus className="h-3.5 w-3.5" /> Nova assinatura
              </Button>
            </CentralAction>
          </>
        }
      />
      <Card className="mt-3 p-4 sm:p-4">
        <FilterGrid
          className={`grid grid-cols-2 gap-3 ${
            hasActiveFilters
              ? "xl:grid-cols-[minmax(220px,2.2fr)_1fr_.7fr_1.1fr_1fr_1fr_1fr_auto]"
              : "xl:grid-cols-[minmax(220px,2.2fr)_1fr_.7fr_1.1fr_1fr_1fr_1fr]"
          }`}
          data-platform-filter-grid
        >
          <Filter label="Busca" className="col-span-2 xl:col-span-1">
            <SearchInput
              value={q}
              onChange={setQ}
              placeholder="Buscar por cliente, responsável ou plano..."
            />
          </Filter>
          <Filter label="Cidade">
            <Select value={city} onChange={(e) => setCity(e.target.value)}>
              <option value="">Todas</option>
              {cities.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </Select>
          </Filter>
          <Filter label="UF">
            <Select value={uf} onChange={(e) => setUf(e.target.value)}>
              <option value="">Todas</option>
              {states.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </Select>
          </Filter>
          <Filter label="Situação">
            <Select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">Todas</option>
              {statusFilterOptions.map((item) => (
                <option key={item.status} value={item.status}>
                  {item.label}
                </option>
              ))}
            </Select>
          </Filter>
          <Filter label="Período">
            <Select
              value={period}
              onChange={(e) => {
                const next = e.target.value as Period;
                setPeriod(next);
                if (next === "all") {
                  setStart("");
                  setEnd("");
                }
              }}
            >
              {LISTING_PERIOD_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Filter>
          <Filter label="Dt. Inicial">
            <DashboardDateInput
              value={period === "custom" ? start : dateValue(range.from)}
              readOnly={period !== "custom"}
              mobilePlaceholder={period === "all" ? "dd/mm/aaaa" : undefined}
              onChange={setStart}
            />
          </Filter>
          <Filter label="Dt. Final">
            <DashboardDateInput
              value={period === "custom" ? end : dateValue(range.to)}
              readOnly={period !== "custom"}
              mobilePlaceholder={period === "all" ? "dd/mm/aaaa" : undefined}
              onChange={setEnd}
            />
          </Filter>
          {hasActiveFilters && (
            <div className="col-span-2 flex justify-end xl:col-span-1 xl:items-end">
              <ClearFiltersButton onClick={clearFilters} />
            </div>
          )}
        </FilterGrid>
      </Card>
      <RefreshContent refreshing={manualRefresh.refreshing}>
        <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
          {statusCards.map((card) => {
            const Icon = card.icon;
            return (
              <IndicatorCard
                key={card.key}
                label={card.label}
                value={counts.get(card.key) ?? 0}
                icon={<Icon />}
                iconClassName={card.color}
              />
            );
          })}
        </div>
      </RefreshContent>
      <RefreshContent refreshing={manualRefresh.refreshing}>
        <div
          data-listing-toolbar
          className="mt-3 hidden justify-end gap-1 md:flex"
          aria-label="Visualização das assinaturas"
        >
          <ExportExcelButton
            fileName="assinaturas"
            headers={[
              "Cliente",
              "Responsável",
              "Plano",
              "Valor bruto",
              "Desconto",
              "Valor líquido",
              "Início",
              "Situação",
            ]}
            rows={visibleRows.map((row) => {
              const client = getClient(row, clientsById);
              return [
                client.name,
                client.responsibleName,
                subscriptionBillingDisplay(row).planName,
                formatPlatformCurrency(subscriptionBillingDisplay(row).grossCents),
                formatPlatformCurrency(row.discountCents),
                formatPlatformCurrency(
                  Math.max(
                    0,
                    subscriptionBillingDisplay(row).grossCents - (row.discountCents ?? 0),
                  ),
                ),
                formatSubscriptionDate(row.startsAt ?? row.currentPeriodStart),
                row.status,
              ];
            })}
            disabled={exportLoads > 0 || Boolean(error)}
          />
          <PresentationToggleButton
            mode="cards"
            data-presentation-toggle
            type="button"
            variant={viewMode === "cards" ? "primary" : "secondary"}
            size="icon"
            aria-label="Visualizar assinaturas em cards"
            aria-pressed={viewMode === "cards"}
            onClick={() => {
              viewModeTouched.current = true;
              setViewMode("cards");
            }}
          />
          <PresentationToggleButton
            mode="list"
            data-presentation-toggle
            type="button"
            variant={viewMode === "list" ? "primary" : "secondary"}
            size="icon"
            aria-label="Visualizar assinaturas em lista"
            aria-pressed={viewMode === "list"}
            onClick={() => {
              viewModeTouched.current = true;
              setViewMode("list");
            }}
          />
        </div>
        {error && <div className="mt-3 text-sm text-destructive">{error}</div>}
        {!filtered.length ? (
          !hasLoaded || exportLoads > 0 ? (
            <Card className={PANEL_SECTION_GAP}>
              <p role="status">Carregando registros...</p>
            </Card>
          ) : !error ? (
            <div className={PANEL_SECTION_GAP}>
              <EmptyState
                icon={<ClipboardList className="h-5 w-5" />}
                title="Nenhuma assinatura encontrada"
                description="Ajuste os filtros ou cadastre uma assinatura."
              />
            </div>
          ) : null
        ) : (
          <>
            <div
              data-platform-card-shell
              className={viewMode === "cards" ? "mt-3 space-y-3" : "hidden"}
            >
              <div
                data-platform-mobile-list
                className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3"
              >
                {visibleRows.map((row) => (
                  <SubscriptionMobileCard
                    key={row.id}
                    row={row}
                    plan={plansById.get(row.plan.id)}
                    client={getClient(row, clientsById)}
                    disabled={busyId === row.id}
                    onFinance={() => void immediate(row, "finance")}
                    onDetail={() => setDetailTarget(row)}
                    onActivate={() => setActivationTarget(row)}
                    onSuspend={() => setDialog({ kind: "suspend", row })}
                    onCancel={() => setDialog({ kind: "cancel", row })}
                    onDelete={() => setDeleting(row)}
                  />
                ))}
              </div>
              <div
                className="overflow-hidden rounded-xl border border-border"
                data-platform-card-pagination
              >
                {paginationFooter}
              </div>
            </div>
            <Card
              className={viewMode === "list" ? "mt-3 overflow-hidden" : "hidden"}
              padding={false}
            >
              <div data-platform-desktop-table className="overflow-x-auto">
                <DataTable className="w-full min-w-[1100px] table-fixed text-xs xl:text-sm">
                  <colgroup>
                    <col className="w-[13%]" />
                    <col className="w-[13%]" />
                    <col className="w-[12%]" />
                    <col className="w-[6%]" />
                    <col className="w-[11%]" />
                    <col className="w-[10%]" />
                    <col className="w-[10%]" />
                    <col className="w-[11%]" />
                    <col className="w-[9%]" />
                    <col className="w-[5%]" />
                  </colgroup>
                  <DataTableHead className="bg-surface-2">
                    <DataTableRow className="border-b border-border text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      <DataTableHeaderCell
                        aria-sort={
                          columnSort?.field === "client"
                            ? columnSort.direction === "asc"
                              ? "ascending"
                              : "descending"
                            : "none"
                        }
                        className="px-4 py-3"
                      >
                        <ColumnSortButton
                          label="Cliente"
                          direction={
                            columnSort?.field === "client" ? columnSort.direction : undefined
                          }
                          onClick={() => toggleColumnSort("client")}
                        />
                      </DataTableHeaderCell>
                      <DataTableHeaderCell
                        aria-sort={
                          columnSort?.field === "responsible"
                            ? columnSort.direction === "asc"
                              ? "ascending"
                              : "descending"
                            : "none"
                        }
                        className="px-2 py-3"
                      >
                        <ColumnSortButton
                          label="Contato responsável"
                          direction={
                            columnSort?.field === "responsible" ? columnSort.direction : undefined
                          }
                          onClick={() => toggleColumnSort("responsible")}
                        />
                      </DataTableHeaderCell>
                      <DataTableHeaderCell
                        aria-sort={
                          columnSort?.field === "plan"
                            ? columnSort.direction === "asc"
                              ? "ascending"
                              : "descending"
                            : "none"
                        }
                        className="px-2 py-3"
                      >
                        <ColumnSortButton
                          label="Plano"
                          direction={
                            columnSort?.field === "plan" ? columnSort.direction : undefined
                          }
                          onClick={() => toggleColumnSort("plan")}
                        />
                      </DataTableHeaderCell>
                      <DataTableHeaderCell
                        aria-sort={
                          columnSort?.field === "type"
                            ? columnSort.direction === "asc"
                              ? "ascending"
                              : "descending"
                            : "none"
                        }
                        className="px-2 py-3"
                      >
                        <ColumnSortButton
                          label="Tipo"
                          direction={
                            columnSort?.field === "type" ? columnSort.direction : undefined
                          }
                          onClick={() => toggleColumnSort("type")}
                        />
                      </DataTableHeaderCell>
                      <DataTableHeaderCell
                        aria-sort={
                          columnSort?.field === "gross"
                            ? columnSort.direction === "asc"
                              ? "ascending"
                              : "descending"
                            : "none"
                        }
                        className="px-2 py-3 text-right leading-tight"
                      >
                        <ColumnSortButton
                          label="Vlr. mensal (bruto)"
                          direction={
                            columnSort?.field === "gross" ? columnSort.direction : undefined
                          }
                          onClick={() => toggleColumnSort("gross")}
                        />
                      </DataTableHeaderCell>
                      <DataTableHeaderCell
                        aria-sort={
                          columnSort?.field === "discount"
                            ? columnSort.direction === "asc"
                              ? "ascending"
                              : "descending"
                            : "none"
                        }
                        className="px-2 py-3 text-right leading-tight"
                      >
                        <ColumnSortButton
                          label="Vlr. desconto"
                          direction={
                            columnSort?.field === "discount" ? columnSort.direction : undefined
                          }
                          onClick={() => toggleColumnSort("discount")}
                        />
                      </DataTableHeaderCell>
                      <DataTableHeaderCell
                        aria-sort={
                          columnSort?.field === "net"
                            ? columnSort.direction === "asc"
                              ? "ascending"
                              : "descending"
                            : "none"
                        }
                        className="px-2 py-3 text-right leading-tight"
                      >
                        <ColumnSortButton
                          label="Vlr. líquido"
                          direction={columnSort?.field === "net" ? columnSort.direction : undefined}
                          onClick={() => toggleColumnSort("net")}
                        />
                      </DataTableHeaderCell>
                      <DataTableHeaderCell
                        aria-sort={
                          columnSort?.field === "date"
                            ? columnSort.direction === "asc"
                              ? "ascending"
                              : "descending"
                            : "none"
                        }
                        className="px-2 py-3 text-center leading-tight"
                      >
                        <ColumnSortButton
                          label="Dt./Hr."
                          direction={
                            columnSort?.field === "date" ? columnSort.direction : undefined
                          }
                          onClick={() => toggleColumnSort("date")}
                        />
                      </DataTableHeaderCell>
                      <DataTableHeaderCell
                        aria-sort={
                          columnSort?.field === "status"
                            ? columnSort.direction === "asc"
                              ? "ascending"
                              : "descending"
                            : "none"
                        }
                        className="px-2 py-3"
                      >
                        <ColumnSortButton
                          label="Status"
                          direction={
                            columnSort?.field === "status" ? columnSort.direction : undefined
                          }
                          onClick={() => toggleColumnSort("status")}
                        />
                      </DataTableHeaderCell>
                      <RecordActionsHeader className="px-2 py-3 text-center">
                        Ações
                      </RecordActionsHeader>
                    </DataTableRow>
                  </DataTableHead>
                  <DataTableBody>
                    {visibleRows.map((row) => {
                      const plan = plansById.get(row.plan.id);
                      const client = getClient(row, clientsById);
                      const gross = subscriptionBillingDisplay(row).grossCents;
                      const discount = row.discountCents ?? 0;
                      return (
                        <DataTableRow
                          key={row.id}
                          className="border-b border-border/60 hover:bg-surface-1"
                        >
                          <DataTableCell
                            className="truncate px-4 py-3 font-medium"
                            title={client.name}
                          >
                            {client.name}
                          </DataTableCell>
                          <DataTableCell
                            className="truncate px-2 py-3"
                            title={client.responsibleName || "Não informado"}
                          >
                            {client.responsibleName}
                          </DataTableCell>
                          <DataTableCell
                            className="truncate px-2 py-3"
                            title={subscriptionBillingDisplay(row).planName}
                          >
                            {subscriptionBillingDisplay(row).planName}
                          </DataTableCell>
                          <DataTableCell className="px-2 py-3">
                            {subscriptionBillingDisplay(row).periodLabel}
                          </DataTableCell>
                          <DataTableCell className="whitespace-nowrap px-2 py-3 text-right">
                            {formatPlatformCurrency(gross)}
                          </DataTableCell>
                          <DataTableCell className="whitespace-nowrap px-2 py-3 text-right">
                            {formatPlatformCurrency(discount)}
                          </DataTableCell>
                          <DataTableCell className="whitespace-nowrap px-2 py-3 text-right font-medium">
                            {formatPlatformCurrency(Math.max(0, gross - discount))}
                          </DataTableCell>
                          <DataTableCell className="whitespace-nowrap px-2 py-3 text-center">
                            {formatSubscriptionDate(row.startsAt ?? row.currentPeriodStart)}
                          </DataTableCell>
                          <DataTableCell className="whitespace-nowrap px-2 py-3">
                            <StatusBadge status={row.status} />
                          </DataTableCell>
                          <DataTableCell className="px-2 py-3 text-center">
                            <Actions
                              status={activationStatus(row)}
                              disabled={busyId === row.id}
                              onFinance={() => void immediate(row, "finance")}
                              onDetail={() => setDetailTarget(row)}
                              onActivate={() => setActivationTarget(row)}
                              onSuspend={() => setDialog({ kind: "suspend", row })}
                              onCancel={() => setDialog({ kind: "cancel", row })}
                              onDelete={() => setDeleting(row)}
                            />
                          </DataTableCell>
                        </DataTableRow>
                      );
                    })}
                  </DataTableBody>
                </DataTable>
              </div>
              {paginationFooter}
            </Card>
          </>
        )}
      </RefreshContent>
      <CreateForm
        open={creating}
        plans={plans}
        onClose={() => setCreating(false)}
        onSaved={() => {
          setCreating(false);
          load();
        }}
      />
      <ActionDialog
        value={dialog}
        onClose={() => setDialog(null)}
        onSaved={() => {
          setDialog(null);
          load();
        }}
      />
      <ConfirmDialog
        open={!!deleting}
        title="Excluir assinatura?"
        description={
          <>
            {"Excluir a assinatura de "}
            <strong>"{deleting?.client?.name ?? deleting?.id}"</strong>? A exclusão será bloqueada
            se houver tenant ou financeiro vinculado.
          </>
        }
        destructive
        confirmLabel="Excluir"
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await platformApi.deleteSubscription(deleting.id);
            setDeleting(null);
            toast.success("Assinatura excluída.");
            await load();
          } catch (error) {
            toast.error((error as Error).message);
          }
        }}
      />
      <ActivationConfirmModal
        value={activationTarget}
        onClose={() => setActivationTarget(null)}
        onConfirm={async (row) => {
          const activated = await immediate(row, "activate");
          if (activated) setActivationTarget(null);
          return activated;
        }}
      />
      <SubscriptionDetailModal
        value={detailTarget}
        plans={plans}
        onSaved={load}
        onClose={() => setDetailTarget(null)}
      />
    </AdminContainer>
  );
}

function SubscriptionMobileCard({
  row,
  plan,
  client,
  disabled,
  onFinance,
  onDetail,
  onActivate,
  onSuspend,
  onCancel,
  onDelete,
}: {
  row: PlatformSubscription;
  plan?: PlatformPlan;
  client: ReturnType<typeof getClient>;
  disabled: boolean;
  onFinance: () => void;
  onDetail: () => void;
  onActivate: () => void;
  onSuspend: () => void;
  onCancel: () => void;
  onDelete: () => void;
}) {
  const gross = subscriptionBillingDisplay(row).grossCents;
  const discount = row.discountCents ?? 0;
  return (
    <RecordCard as="article" className="min-w-0">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate !text-base !leading-6 font-semibold">{client.name}</h3>
          <p className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
            <Building2 className="h-3.5 w-3.5" />
            {client.document || "Documento não informado"}
          </p>
          <p className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
            <UserRound className="h-3.5 w-3.5" />
            {client.responsibleName}
          </p>
          <p className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
            <Phone className="h-3.5 w-3.5" />
            {client.phone || "Telefone não informado"}
          </p>
          <p className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
            <Mail className="h-3.5 w-3.5" />
            {client.responsibleEmail || "E-mail não informado"}
          </p>
        </div>
        <StatusBadge status={row.status} />
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-3 border-y border-border/70 py-3 text-sm">
        <MobileSubscriptionDetail label="Plano" value={subscriptionBillingDisplay(row).planName} />
        <MobileSubscriptionDetail
          label="Tipo"
          value={subscriptionBillingDisplay(row).periodLabel}
        />
        <MobileSubscriptionDetail label="Valor bruto" value={formatPlatformCurrency(gross)} />
        <MobileSubscriptionDetail label="Desconto" value={formatPlatformCurrency(discount)} />
        <MobileSubscriptionDetail
          label="Valor líquido"
          value={formatPlatformCurrency(Math.max(0, gross - discount))}
        />
        <MobileSubscriptionDetail
          label="Início"
          value={formatSubscriptionDate(row.startsAt ?? row.currentPeriodStart)}
        />
      </dl>
      <p className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
        <CalendarDays className="h-3.5 w-3.5" />
        {formatSubscriptionDate(row.currentPeriodStart)}
        {" a "}
        {row.indefinite ? "Indeterminado" : formatSubscriptionDate(row.currentPeriodEnd)}
      </p>
      <div className="mt-3 flex justify-end">
        <SubscriptionCardActions
          status={activationStatus(row)}
          disabled={disabled}
          onFinance={onFinance}
          onDetail={onDetail}
          onActivate={onActivate}
          onSuspend={onSuspend}
          onCancel={onCancel}
          onDelete={onDelete}
        />
      </div>
    </RecordCard>
  );
}

function SubscriptionCardActions({
  status,
  disabled,
  onDetail,
  onFinance,
  onActivate,
  onSuspend,
  onCancel,
  onDelete,
}: {
  status: FlowStatus;
  disabled: boolean;
  onDetail: () => void;
  onFinance: () => void;
  onActivate: () => void;
  onSuspend: () => void;
  onCancel: () => void;
  onDelete: () => void;
}) {
  const canGenerateFinance = status === "DRAFT" || status === "TRIALING";
  const canActivate = ["FINANCE_RELEASED", "SUSPENDED", "CANCELLED"].includes(status);
  const canSuspend = status === "ACTIVE";
  const canCancel = status !== "CANCELLED";
  const activateLabel =
    status === "SUSPENDED" || status === "CANCELLED" ? "Reativar assinatura" : "Ativar assinatura";

  return (
    <div
      data-record-actions
      className="flex flex-wrap items-center justify-end gap-1"
      aria-label="Ações da assinatura"
    >
      <RecordActionGroup>
        <CardActionIcon
          icon={Eye}
          label="Detalhar"
          tone="primary"
          disabled={disabled}
          onClick={onDetail}
        />
        <CentralAction permission="platform.subscriptions.update">
          <CardActionIcon
            icon={DollarSign}
            label="Gerar financeiro"
            tone="success"
            disabled={disabled || !canGenerateFinance}
            onClick={onFinance}
          />
        </CentralAction>
        <CentralAction permission="platform.subscriptions.update">
          <CardActionIcon
            icon={Play}
            label={activateLabel}
            tone="primary"
            disabled={disabled || !canActivate}
            onClick={onActivate}
          />
        </CentralAction>
        <CentralAction permission="platform.subscriptions.update">
          <CardActionIcon
            icon={Pause}
            label="Suspender assinatura"
            tone="destructive"
            disabled={disabled || !canSuspend}
            onClick={onSuspend}
          />
        </CentralAction>
        <CentralAction permission="platform.subscriptions.delete">
          <CardActionIcon
            icon={Trash2}
            label="Excluir assinatura"
            tone="destructive"
            disabled={disabled}
            onClick={onDelete}
          />
        </CentralAction>
        <CentralAction permission="platform.subscriptions.cancel">
          <CardActionIcon
            icon={Ban}
            label="Cancelar assinatura"
            tone="destructive"
            disabled={disabled || !canCancel}
            onClick={onCancel}
          />
        </CentralAction>
      </RecordActionGroup>
    </div>
  );
}

function CardActionIcon({
  icon: Icon,
  label,
  tone,
  disabled,
  onClick,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  tone: "primary" | "success" | "destructive";
  disabled: boolean;
  onClick: () => void;
}) {
  const toneClass = {
    primary: "action-hover-primary",
    success: "action-hover-success",
    destructive: "action-hover-destructive",
  }[tone];

  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-surface-1 text-muted-foreground transition disabled:cursor-not-allowed disabled:opacity-50 ${toneClass}`}
    >
      <Icon className="h-4 w-4" />
    </button>
  );
}

function MobileSubscriptionDetail({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 truncate font-medium">{value}</dd>
    </div>
  );
}

export function CreateForm({
  open,
  plans,
  onClose,
  onSaved,
}: {
  open: boolean;
  plans: PlatformPlan[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const activePlans = React.useMemo(
    () => plans.filter((item) => item.status === "ACTIVE"),
    [plans],
  );
  const [customerOptions, setCustomerOptions] = React.useState<PlatformRootCustomerOption[]>([]);
  const [customerQuery, setCustomerQuery] = React.useState("");
  const [customerPage, setCustomerPage] = React.useState(1);
  const [customerTotalPages, setCustomerTotalPages] = React.useState(1);
  const [customersLoading, setCustomersLoading] = React.useState(false);
  const [customersError, setCustomersError] = React.useState("");
  const requestId = React.useRef("");
  const eligibleClients = React.useMemo(
    () =>
      customerOptions
        .filter((option) => option.commercialProfile?.status !== "CANCELLED")
        .map((option) => ({
          id: option.id,
          name: option.name,
          responsibleName:
            option.commercialProfile?.responsibleName ?? option.responsibleContactName ?? "",
          responsibleEmail: option.commercialProfile?.responsibleEmail ?? option.email ?? "",
        })),
    [customerOptions],
  );
  React.useEffect(() => {
    if (!open) return;
    let active = true;
    const current = captureUnifiedSessionRequestGuard();
    setCustomersLoading(true);
    setCustomersError("");
    setCustomerOptions([]);
    platformApi
      .subscriptionCustomerOptions({
        q: customerQuery || undefined,
        page: customerPage,
        pageSize: 100,
      })
      .then((result) => {
        current();
        if (active) {
          setCustomerOptions(result.items);
          setCustomerTotalPages(result.totalPages);
        }
      })
      .catch((error) => {
        if (active) setCustomersError((error as Error).message);
      })
      .finally(() => {
        if (active) setCustomersLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, customerQuery, customerPage]);
  const [clientId, setClientId] = React.useState("");
  const [planId, setPlanId] = React.useState("");
  const [billingPeriod, setBillingPeriod] = React.useState<"MONTHLY" | "YEARLY" | "">("");
  const [tenantSlug, setTenantSlug] = React.useState("");
  const [responsibleName, setResponsibleName] = React.useState("");
  const [responsibleEmail, setResponsibleEmail] = React.useState("");
  const [gross, setGross] = React.useState("0,00");
  const [discount, setDiscount] = React.useState("0,00");
  const [coupon, setCoupon] = React.useState(false);
  const [startsAt, setStartsAt] = React.useState("");
  const [endsAt, setEndsAt] = React.useState("");
  const [indefinite, setIndefinite] = React.useState(true);
  const [notes, setNotes] = React.useState("");
  const [errors, setErrors] = React.useState<Record<string, boolean>>({});
  const [saving, setSaving] = React.useState(false);
  React.useEffect(() => {
    if (!open) return;
    setErrors({});
    setClientId("");
    setCustomerQuery("");
    setCustomerPage(1);
    requestId.current = crypto.randomUUID();
    setPlanId("");
    setBillingPeriod("");
    setTenantSlug("");
    setGross(formatPlatformMoneyInput(0));
    setDiscount("0,00");
    setCoupon(false);
    setStartsAt(new Date().toISOString().slice(0, 10));
    setEndsAt("");
    setIndefinite(true);
    setNotes("");
  }, [activePlans, open]);
  const [chosenClient, setChosenClient] = React.useState<(typeof eligibleClients)[number] | null>(
    null,
  );
  const client =
    eligibleClients.find((item) => item.id === clientId) ??
    (chosenClient?.id === clientId ? chosenClient : undefined);
  const responsibleSource = React.useRef(client);
  responsibleSource.current = client;
  React.useEffect(() => {
    const selected = responsibleSource.current;
    setResponsibleName(selected?.responsibleName ?? "");
    setResponsibleEmail(selected?.responsibleEmail ?? "");
  }, [client?.id]);
  const grossCents = parsePlatformMoneyToCents(gross);
  const discountCents = coupon ? parsePlatformMoneyToCents(discount) : 0;
  const net = Math.max(0, grossCents - discountCents);
  React.useEffect(() => {
    setErrors((current) => {
      const next = { ...current };
      if (client) delete next.clientId;
      if (responsibleName.trim()) delete next.responsibleName;
      if (responsibleEmail.trim()) delete next.responsibleEmail;
      if (planId) delete next.planId;
      if (billingPeriod) delete next.billingPeriod;
      if (
        /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(tenantSlug) &&
        tenantSlug.length >= 3 &&
        tenantSlug.length <= 63
      )
        delete next.tenantSlug;
      if (startsAt) delete next.startsAt;
      if (indefinite || endsAt) delete next.endsAt;
      if (grossCents > 0) delete next.gross;
      if (!coupon || discountCents > 0) delete next.discount;
      return Object.keys(next).length === Object.keys(current).length ? current : next;
    });
  }, [
    client,
    responsibleName,
    responsibleEmail,
    coupon,
    discountCents,
    endsAt,
    grossCents,
    indefinite,
    planId,
    startsAt,
    billingPeriod,
    tenantSlug,
  ]);
  async function save() {
    if (saving || customersLoading || customersError) return;
    const nextErrors: Record<string, boolean> = {
      ...(!client ? { clientId: true } : {}),
      ...(!responsibleName.trim() ? { responsibleName: true } : {}),
      ...(!responsibleEmail.trim() ? { responsibleEmail: true } : {}),
      ...(!planId ? { planId: true } : {}),
      ...(!billingPeriod ? { billingPeriod: true } : {}),
      ...(!tenantSlug.trim() ? { tenantSlug: true } : {}),
      ...(!startsAt ? { startsAt: true } : {}),
      ...(!indefinite && !endsAt ? { endsAt: true } : {}),
      ...(!gross.trim() ? { gross: true } : {}),
      ...(coupon && !discount.trim() ? { discount: true } : {}),
    };
    if (Object.keys(nextErrors).length) {
      setErrors(nextErrors);
      showRequiredFieldsToast(
        [
          ["clientId", "Cliente"],
          ["responsibleName", "Contato responsável"],
          ["responsibleEmail", "E-mail do responsável"],
          ["planId", "Plano"],
          ["billingPeriod", "Tipo"],
          ["tenantSlug", "Nome da base da tenant"],
          ["startsAt", "Início do período"],
          ["endsAt", "Fim do período"],
          ["gross", "Valor mensal (bruto)"],
          ["discount", "Valor de desconto"],
        ]
          .filter(([key]) => nextErrors[key])
          .map(([, label]) => label),
      );
      return;
    }
    if (
      !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(tenantSlug) ||
      tenantSlug.length < 3 ||
      tenantSlug.length > 63
    ) {
      setErrors((current) => ({ ...current, tenantSlug: true }));
      return void toast.error(
        "Informe o nome da base com 3 a 63 letras minúsculas, números ou hífens.",
      );
    }
    if (grossCents <= 0) {
      setErrors({ gross: true });
      return void toast.error("Informe um valor mensal válido.");
    }
    if (coupon && discountCents <= 0) {
      setErrors({ discount: true });
      return void toast.error("Informe o valor de desconto.");
    }
    if (discountCents > grossCents)
      return void toast.error("O desconto não pode ser maior que o valor mensal.");
    if (!indefinite && !endsAt)
      return void toast.error("Informe o fim do período ou marque Indeterminado.");
    if (!indefinite && endsAt < startsAt)
      return void toast.error("O fim do período não pode ser anterior ao início.");
    setSaving(true);
    try {
      await platformApi.createCustomerSubscription(clientId, {
        requestId: requestId.current,
        planId,
        billingPeriod: billingPeriod as "MONTHLY" | "YEARLY",
        tenantSlug,
        responsibleName: responsibleName.trim(),
        responsibleEmail: responsibleEmail.trim().toLowerCase(),
        startsAt: new Date(`${startsAt}T12:00:00`).toISOString(),
        currentPeriodEnd: indefinite ? undefined : new Date(`${endsAt}T12:00:00`).toISOString(),
        indefinite,
        monthlyValueCents: grossCents,
        discountCents,
        notes: notes.trim() || undefined,
      });
      toast.success("Assinatura cadastrada.");
      onSaved();
    } catch (saveError) {
      toast.error((saveError as Error).message);
    } finally {
      setSaving(false);
    }
  }
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Nova Assinatura"
      size="xl"
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            variant="primary"
            className="save-action-button"
            disabled={saving || customersLoading || Boolean(customersError)}
            onClick={() => void save()}
          >
            {saving ? "Salvando..." : "Salvar"}
          </Button>
        </>
      }
    >
      <div className="grid min-w-0 gap-3 lg:grid-cols-2">
        <section className="min-w-0 rounded-xl border border-border p-3">
          <h3 className="mb-3 font-semibold">Dados da assinatura</h3>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
            <div className="sm:col-span-2">
              <Field label="Status *">
                <div className="flex min-h-10 items-center rounded-lg border border-border bg-surface-1 px-3 [&>span]:!text-base [&>span>span:first-child]:!h-2.5 [&>span>span:first-child]:!w-2.5">
                  <span className="inline-flex items-center gap-2 text-base text-foreground">
                    <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-sky-500" />
                    Em cadastro
                  </span>
                </div>
              </Field>
            </div>
            <div className="sm:col-span-4">
              <Field asLabel={false} label="Cliente *">
                <SearchableSelect
                  label="Cliente"
                  value={clientId}
                  options={eligibleClients}
                  query={customerQuery}
                  onQuery={(value) => {
                    setCustomerQuery(value);
                    setCustomerPage(1);
                  }}
                  onChange={(id) => {
                    setClientId(id);
                    setChosenClient(eligibleClients.find((item) => item.id === id) ?? null);
                  }}
                  selectedName={client?.name}
                  disabled={saving}
                  loading={customersLoading}
                  error={customersError || undefined}
                  placeholder="Buscar em Cadastros → Clientes..."
                  invalid={Boolean(errors.clientId)}
                  className={requiredFieldClassName(Boolean(errors.clientId))}
                  footer={
                    customerTotalPages > 1 ? (
                      <div className="flex items-center justify-between gap-2 border-t border-border pt-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={customersLoading || customerPage === 1}
                          onClick={() => setCustomerPage((page) => page - 1)}
                        >
                          Anterior
                        </Button>
                        <span className="text-xs">
                          {"Página "}
                          {customerPage}
                          {" de "}
                          {customerTotalPages}
                        </span>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={customersLoading || customerPage >= customerTotalPages}
                          onClick={() => setCustomerPage((page) => page + 1)}
                        >
                          Próxima
                        </Button>
                      </div>
                    ) : undefined
                  }
                />
                {customersError && (
                  <p role="alert" className="text-xs text-destructive">
                    {customersError}
                  </p>
                )}
              </Field>
            </div>
            <div className="col-span-2 sm:col-span-6">
              <Field label="Nome da base da tenant *">
                <Input
                  value={tenantSlug}
                  onChange={(event) =>
                    setTenantSlug(event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))
                  }
                  placeholder="Ex.: goldtek"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  maxLength={63}
                  aria-invalid={Boolean(errors.tenantSlug)}
                  className={requiredFieldClassName(Boolean(errors.tenantSlug))}
                />
              </Field>
            </div>
            <div className="sm:col-span-3">
              <Field label="Contato responsável *">
                <Input
                  disabled={saving || !client}
                  value={responsibleName}
                  onChange={(event) => setResponsibleName(event.target.value)}
                  className={requiredFieldClassName(Boolean(errors.responsibleName))}
                  aria-invalid={Boolean(errors.responsibleName)}
                />
              </Field>
            </div>
            <div className="sm:col-span-3">
              <Field label="E-mail do responsável *">
                <Input
                  disabled={saving || !client}
                  type="email"
                  value={responsibleEmail}
                  onChange={(event) => setResponsibleEmail(event.target.value)}
                  className={requiredFieldClassName(Boolean(errors.responsibleEmail))}
                  aria-invalid={Boolean(errors.responsibleEmail)}
                />
              </Field>
            </div>
            <div className="sm:col-span-3">
              <Field label="Plano *">
                <Select
                  value={planId}
                  className={requiredFieldClassName(Boolean(errors.planId))}
                  aria-invalid={Boolean(errors.planId)}
                  onChange={(e) => {
                    const id = e.target.value;
                    setPlanId(id);
                    const plan = activePlans.find((item) => item.id === id);
                    setBillingPeriod(
                      plan?.billingPeriod === "YEARLY"
                        ? "YEARLY"
                        : plan?.billingPeriod === "MONTHLY"
                          ? "MONTHLY"
                          : "",
                    );
                    if (plan?.priceCents != null)
                      setGross(formatPlatformMoneyInput(plan.priceCents));
                  }}
                >
                  <option value="" disabled>
                    {activePlans.length ? "Selecione o plano..." : "Nenhum plano ativo disponível"}
                  </option>
                  {activePlans.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <div className="sm:col-span-3">
              <Field label="Tipo *">
                <Select
                  value={billingPeriod}
                  onChange={(event) => setBillingPeriod(event.target.value as "MONTHLY" | "YEARLY")}
                  aria-invalid={Boolean(errors.billingPeriod)}
                  className={requiredFieldClassName(Boolean(errors.billingPeriod))}
                >
                  <option value="" disabled>
                    Selecione...
                  </option>
                  <option value="MONTHLY">Mensal</option>
                  <option value="YEARLY">Anual</option>
                </Select>
              </Field>
            </div>
            <div className="sm:col-span-3">
              <Field label="Valor mensal (bruto) *">
                <Money value={gross} onChange={setGross} invalid={Boolean(errors.gross)} />
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Field label="Possui cupom de desconto *">
                <ToggleLine value={coupon} onChange={setCoupon} />
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Field label={`Valor de desconto${coupon ? " *" : ""}`}>
                <Money
                  value={coupon ? discount : "0,00"}
                  disabled={!coupon}
                  onChange={setDiscount}
                  invalid={Boolean(errors.discount)}
                />
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Field label="Valor final (líquido) *">
                <Money value={formatPlatformMoneyInput(net)} disabled onChange={() => undefined} />
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Field label="Início do período *">
                <div
                  aria-invalid={Boolean(errors.startsAt)}
                  className={`rounded-lg border ${errors.startsAt ? `${requiredFieldClassName(true)} [&_input]:!border-transparent` : "border-transparent"}`}
                >
                  <DashboardDateInput value={startsAt} readOnly={false} onChange={setStartsAt} />
                </div>
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Field label="Fim do período">
                <div
                  aria-invalid={Boolean(errors.endsAt)}
                  className={`rounded-lg border ${errors.endsAt ? `${requiredFieldClassName(true)} [&_input]:!border-transparent` : "border-transparent"}`}
                >
                  <DashboardDateInput value={endsAt} readOnly={indefinite} onChange={setEndsAt} />
                </div>
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Field label="Indeterminado">
                <ToggleLine
                  value={indefinite}
                  onChange={(checked) => {
                    setIndefinite(checked);
                    if (checked) setEndsAt("");
                  }}
                />
              </Field>
            </div>
            <div className="col-span-2 sm:col-span-6">
              <Field label="Nota">
                <Textarea
                  rows={4}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Informações adicionais sobre a assinatura..."
                />
              </Field>
            </div>
          </div>
        </section>
        <SelectedPlanSummary plan={activePlans.find((item) => item.id === planId)} />
      </div>
    </Modal>
  );
}

function Actions({
  status,
  disabled,
  onDetail,
  onFinance,
  onActivate,
  onSuspend,
  onCancel,
  onDelete,
}: {
  status: FlowStatus;
  disabled: boolean;
  onDetail: () => void;
  onFinance: () => void;
  onActivate: () => void;
  onSuspend: () => void;
  onCancel: () => void;
  onDelete: () => void;
}) {
  const [open, setOpen] = React.useState(false);
  const [position, setPosition] = React.useState({ top: 0, left: 0 });
  const buttonRef = React.useRef<HTMLButtonElement>(null);
  const menuRef = React.useRef<HTMLDivElement>(null);
  const canGenerateFinance = status === "DRAFT" || status === "TRIALING";
  const canActivate = ["FINANCE_RELEASED", "SUSPENDED", "CANCELLED"].includes(status);
  const canSuspend = status === "ACTIVE";
  const canCancel = status !== "CANCELLED";

  const updatePosition = React.useCallback(() => {
    const button = buttonRef.current;
    if (!button) return;
    const rect = button.getBoundingClientRect();
    const menuWidth = 224;
    const menuHeight = 218;
    const gap = 4;
    const left = Math.min(window.innerWidth - menuWidth - 8, Math.max(8, rect.right - menuWidth));
    const top =
      rect.bottom + menuHeight + gap <= window.innerHeight
        ? rect.bottom + gap
        : Math.max(8, rect.top - menuHeight - gap);
    setPosition({ top, left });
  }, []);

  React.useEffect(() => {
    if (!open) return;
    updatePosition();
    const closeOnOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!buttonRef.current?.contains(target) && !menuRef.current?.contains(target)) {
        setOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    document.addEventListener("mousedown", closeOnOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
      document.removeEventListener("mousedown", closeOnOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open, updatePosition]);

  const menu = open ? (
    <div
      ref={menuRef}
      role="menu"
      className="fixed z-[100] w-56 rounded-lg border border-border bg-card p-1 shadow-xl"
      style={position}
    >
      <ActionButton
        icon={Eye}
        label="Detalhar"
        tone="primary"
        disabled={disabled}
        onClick={onDetail}
        onClose={() => setOpen(false)}
      />
      <CentralAction permission="platform.subscriptions.update">
        <ActionButton
          icon={DollarSign}
          label="Gerar financeiro"
          tone="success"
          disabled={disabled || !canGenerateFinance}
          onClick={onFinance}
          onClose={() => setOpen(false)}
        />
      </CentralAction>
      <CentralAction permission="platform.subscriptions.update">
        <ActionButton
          icon={Play}
          label={
            status === "SUSPENDED" || status === "CANCELLED"
              ? "Reativar assinatura"
              : "Ativar assinatura"
          }
          tone="primary"
          disabled={disabled || !canActivate}
          onClick={onActivate}
          onClose={() => setOpen(false)}
        />
      </CentralAction>
      <CentralAction permission="platform.subscriptions.update">
        <ActionButton
          icon={Pause}
          label="Suspender assinatura"
          tone="destructive"
          disabled={disabled || !canSuspend}
          onClick={onSuspend}
          onClose={() => setOpen(false)}
        />
      </CentralAction>
      <CentralAction permission="platform.subscriptions.delete">
        <ActionButton
          icon={Trash2}
          label="Excluir assinatura"
          tone="destructive"
          disabled={disabled}
          onClick={onDelete}
          onClose={() => setOpen(false)}
        />
      </CentralAction>
      <CentralAction permission="platform.subscriptions.cancel">
        <ActionButton
          icon={Ban}
          label="Cancelar assinatura"
          disabled={disabled || !canCancel}
          onClick={onCancel}
          onClose={() => setOpen(false)}
          tone="destructive"
        />
      </CentralAction>
    </div>
  ) : null;

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label="Ações"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-surface-1 hover:bg-surface-2"
      >
        <MoreVertical className="h-4 w-4" />
        <span className="sr-only">Ações</span>
      </button>
      {menu && typeof document !== "undefined" ? createPortal(menu, document.body) : null}
    </>
  );
}
function ActionButton({
  icon: Icon,
  label,
  disabled,
  tone,
  onClick,
  onClose,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  disabled: boolean;
  tone: "primary" | "success" | "destructive";
  onClick: () => void;
  onClose: () => void;
}) {
  const toneClass = {
    primary: "action-hover-primary",
    success: "action-hover-success",
    destructive: "action-hover-destructive",
  }[tone];

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => {
        onClick();
        onClose();
      }}
      className={`flex w-full items-center gap-2 rounded-md border border-transparent px-3 py-2 text-left text-sm transition disabled:opacity-50 ${toneClass}`}
    >
      <Icon className="h-4 w-4" />
      {label}
    </button>
  );
}

function ActionDialog({
  value,
  onClose,
  onSaved,
}: {
  value: { kind: "suspend" | "cancel"; row: PlatformSubscription } | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [reason, setReason] = React.useState("");
  const [reasonError, setReasonError] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  React.useEffect(() => {
    setReason("");
    setReasonError(false);
  }, [value]);
  React.useEffect(() => {
    if (reason.trim()) setReasonError(false);
  }, [reason]);
  if (!value) return null;
  const current = value;
  const status = normalizeSubscriptionStatus(current.row.status);
  const suspend = current.kind === "suspend";
  async function confirm() {
    if (suspend && status !== "ACTIVE")
      return void toast.error(
        status === "SUSPENDED"
          ? "O registro já se encontra suspenso e não pode ser suspenso novamente."
          : "A suspensão só é permitida para uma assinatura ativa.",
      );
    if (suspend && !reason.trim()) {
      setReasonError(true);
      showRequiredFieldsToast(["Motivo da suspensão"]);
      return;
    }
    if (!suspend && status === "CANCELLED")
      return void toast.error(
        "O registro já se encontra cancelado e não pode ser cancelado novamente.",
      );
    if (
      !suspend &&
      !["DRAFT", "TRIALING", "PENDING_FINANCE", "FINANCE_RELEASED", "ACTIVE", "SUSPENDED"].includes(
        status,
      )
    )
      return void toast.error("O cancelamento não é permitido no status atual.");
    setSaving(true);
    try {
      if (suspend) {
        await platformApi.suspendSubscription(current.row.id, { reason: reason.trim() });
        toast.success("Assinatura suspensa.");
      } else {
        await platformApi.cancelSubscription(current.row.id, {
          reason: "Cancelamento confirmado pelo administrador da plataforma.",
          cancelAtPeriodEnd: false,
        });
        toast.success("Assinatura cancelada.");
      }
      onSaved();
    } catch (actionError) {
      toast.error((actionError as Error).message);
    } finally {
      setSaving(false);
    }
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={suspend ? "Suspender assinatura" : "Cancelar assinatura"}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Voltar
          </Button>
          <Button
            variant={suspend ? "primary" : "destructive"}
            disabled={saving}
            onClick={() => void confirm()}
          >
            {saving ? "Processando..." : "Confirmar"}
          </Button>
        </>
      }
    >
      {suspend ? (
        <Field label="Motivo da suspensão *">
          <Textarea
            rows={4}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className={requiredFieldClassName(reasonError)}
            aria-invalid={reasonError}
          />
        </Field>
      ) : (
        <p className="text-sm text-muted-foreground">
          Confirma o cancelamento desta assinatura? A Tenant vinculada e todos os seus dados serão
          excluídos definitivamente. A assinatura, o cliente, o financeiro e o histórico do Platform
          serão preservados.
        </p>
      )}
    </Modal>
  );
}

function ActivationConfirmModal({
  value,
  onClose,
  onConfirm,
}: {
  value: PlatformSubscription | null;
  onClose: () => void;
  onConfirm: (row: PlatformSubscription) => Promise<boolean>;
}) {
  const [saving, setSaving] = React.useState(false);
  const status = value ? normalizeSubscriptionStatus(value.status) : null;
  const reactivatingSuspended = status === "SUSPENDED";
  const recreatingCancelled = status === "CANCELLED";
  const reactivating = reactivatingSuspended || recreatingCancelled;

  const confirm = async () => {
    if (!value) return;
    setSaving(true);
    try {
      await onConfirm(value);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={Boolean(value)}
      onClose={onClose}
      closeOnBackdrop={!saving}
      title={reactivating ? "Reativar assinatura" : "Ativar assinatura"}
      description="Confirme os dados antes de continuar."
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Voltar
          </Button>
          <Button onClick={() => void confirm()} disabled={saving}>
            {saving ? "Processando..." : reactivating ? "Reativar" : "Ativar"}
          </Button>
        </>
      }
    >
      {value && (
        <div className="space-y-3 text-sm">
          <div className="rounded-lg border border-border bg-surface-1 p-4">
            <div className="font-semibold">{value.client?.name ?? value.tenant?.name}</div>
            <div className="mt-1 text-muted-foreground">
              {"Plano "}
              {value.plan.name}
            </div>
          </div>
          <p className="text-muted-foreground">
            {reactivating
              ? recreatingCancelled
                ? "Uma nova Tenant será criada e configurada do zero. Os dados da Tenant excluída não serão recuperados."
                : "A Tenant existente e o acesso dos usuários serão restabelecidos."
              : "A Tenant será criada e configurada conforme o plano. O convite para definição da senha será enviado ao e-mail do responsável."}
          </p>
        </div>
      )}
    </Modal>
  );
}

function RevisionSummary({ snapshot }: { snapshot: Record<string, unknown> }) {
  const sold = snapshot.commercialSnapshot as { name?: string } | null;
  const products = Array.isArray(snapshot.compositionSnapshot)
    ? (snapshot.compositionSnapshot as Array<{
        productId: string;
        productName: string;
        items: Array<{ itemId: string; itemName: string; quantity: number }>;
      }>)
    : null;
  return (
    <div className="mt-2 space-y-2 rounded-lg bg-surface-1 p-3 text-sm">
      <p>
        {"Plano: "}
        {sold?.name ?? "Original não registrado"}
      </p>
      <p>
        Valor negociado:{" "}
        {typeof snapshot.monthlyValueCents === "number"
          ? formatPlatformCurrency(snapshot.monthlyValueCents)
          : "Não registrado"}
      </p>
      {products ? (
        products.map((product) => (
          <div key={product.productId}>
            <p className="font-medium">{product.productName}</p>
            {product.items.map((item) => (
              <p key={item.itemId}>
                {item.itemName}
                {": "}
                {item.quantity}
              </p>
            ))}
          </div>
        ))
      ) : (
        <p>Composição original não registrada.</p>
      )}
    </div>
  );
}

function SubscriptionDetailModal({
  value,
  plans,
  onSaved,
  onClose,
}: {
  value: PlatformSubscription | null;
  plans: PlatformPlan[];
  onSaved: () => void;
  onClose: () => void;
}) {
  const [invoiceSort, setInvoiceSort] = React.useState<ColumnSortState>(null);
  const [tab, setTab] = React.useState<"general" | "history">("general");
  const [detail, setDetail] = React.useState<PlatformSubscriptionDetail | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [editing, setEditing] = React.useState(false);
  const [nextPlanId, setNextPlanId] = React.useState("");
  const [changeReason, setChangeReason] = React.useState("");
  const [confirmed, setConfirmed] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  async function changeContract() {
    if (
      !detail ||
      nextPlanId === detail.plan.id ||
      !nextPlanId ||
      !changeReason.trim() ||
      !confirmed
    )
      return;
    setSaving(true);
    setError(null);
    try {
      await platformApi.updateSubscription(detail.id, {
        planId: nextPlanId,
        reason: changeReason.trim(),
        confirmContractChange: confirmed,
      });
      setDetail(await platformApi.subscription(detail.id));
      setEditing(false);
      setConfirmed(false);
      setChangeReason("");
      onSaved();
      toast.success("Alteração contratual registrada no histórico.");
    } catch (e) {
      setError(apiErrorMessageWithRequestId(e));
    } finally {
      setSaving(false);
    }
  }

  React.useEffect(() => {
    if (!value) {
      setDetail(null);
      setError(null);
      return;
    }
    let active = true;
    setTab("general");
    setInvoiceSort(null);
    setEditing(false);
    setConfirmed(false);
    setChangeReason("");
    setNextPlanId(value.plan.id);
    setDetail(null);
    setError(null);
    platformApi
      .subscription(value.id)
      .then((result) => {
        if (active) setDetail(result);
      })
      .catch((reason) => {
        if (active) setError((reason as Error).message);
      });
    return () => {
      active = false;
    };
  }, [value]);

  // The detail endpoint intentionally supplies the latest 20 invoices, not a paginated ledger.
  const orderedInvoices = sortTableRecords(
    detail?.invoices ?? [],
    invoiceSort,
    (invoice, field) => {
      switch (field) {
        case "Fatura":
          return invoice.number;
        case "Referência":
          return invoice.reference || "—";
        case "Vencimento":
          return invoice.dueAt ? Date.parse(invoice.dueAt) : 0;
        case "Total":
          return invoice.totalCents;
        case "Pago":
          return invoice.paidCents;
        case "Liberada":
          return invoice.released ? "Sim" : "Não";
        case "Status":
          return invoiceStatusLabel(invoice.status);
        default:
          return "";
      }
    },
  );
  const gross = detail?.monthlyValueCents ?? 0;
  const soldPlan = detail?.commercialSnapshot;
  const discount = detail?.discountCents ?? 0;

  return (
    <Modal
      open={Boolean(value)}
      onClose={onClose}
      title="Detalhes da assinatura"
      description="Visão completa do cliente, plano, assinatura e financeiro."
      size="xl"
      footer={
        <Button variant="secondary" onClick={onClose}>
          Fechar
        </Button>
      }
    >
      {!detail && !error && (
        <div className="py-12 text-center text-sm text-muted-foreground">
          Carregando detalhes...
        </div>
      )}
      {error && (
        <div className="rounded-lg bg-destructive/10 p-4 text-sm text-destructive">{error}</div>
      )}
      {detail && (
        <div className="space-y-3">
          <div
            role="tablist"
            aria-label="Detalhes da assinatura"
            className="flex border-b border-border"
          >
            {(
              [
                { id: "general", label: "Geral" },
                { id: "history", label: "Histórico" },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                role="tab"
                aria-selected={tab === item.id}
                className={`px-4 py-3 text-sm ${tab === item.id ? "border-b-2 border-primary text-primary" : "text-muted-foreground"}`}
                onClick={() => setTab(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div hidden={tab !== "general"} className="space-y-3">
            <DetailSection title="Cliente" subtitle="Dados cadastrais e contato responsável.">
              <DetailValue label="Nome" value={detail.client?.name ?? detail.tenant?.name ?? "—"} />
              <DetailValue label="CPF / CNPJ" value={detail.client?.document ?? "Não informado"} />
              <DetailValue label="Telefone" value={detail.client?.phone ?? "Não informado"} />
              <DetailValue
                label="Responsável"
                value={detail.client?.responsibleName ?? detail.tenant?.responsibleName ?? "—"}
              />
              <DetailValue
                label="E-mail"
                value={detail.client?.responsibleEmail ?? detail.tenant?.responsibleEmail ?? "—"}
              />
              <DetailValue
                label="Cidade/UF"
                value={detail.client ? `${detail.client.city} / ${detail.client.state}` : "—"}
              />
              <DetailValue label="Situação do cliente" value={detail.client?.status ?? "—"} />
              <DetailValue
                label="Cadastro"
                value={formatOptionalDateTime(detail.client?.registeredAt ?? null)}
              />
              <DetailValue
                label="Observações"
                value={detail.client?.notes || "Sem observações"}
                wide
              />
            </DetailSection>

            <DetailSection title="Plano" subtitle="Configuração contratada pela assinatura.">
              <DetailValue
                label="Plano contratado"
                value={soldPlan?.name ?? "Legado — nome original não registrado"}
              />
              <DetailValue
                label="Código"
                value={soldPlan?.code ?? "Não registrado no contrato legado"}
              />
              <DetailValue label="Status" value={detail.plan.status} />
              <DetailValue
                label="Periodicidade"
                value={
                  soldPlan
                    ? soldPlan.billingPeriod === "YEARLY"
                      ? "Anual"
                      : soldPlan.billingPeriod === "MONTHLY"
                        ? "Mensal"
                        : "Manual"
                    : "Não registrada no contrato legado"
                }
              />
              <DetailValue
                label="Preço do plano"
                value={
                  soldPlan?.priceCents == null
                    ? "Não registrado"
                    : formatPlatformCurrency(soldPlan.priceCents)
                }
              />
              <DetailValue
                label="Dias de trial"
                value={soldPlan ? String(soldPlan.trialDays) : "Não registrado"}
              />
              <DetailValue
                label="Descrição"
                value={soldPlan?.description ?? "Não registrada no contrato"}
                wide
              />
              <DetailValue label="Limites" value={formatKeyValues(detail.limitsSnapshot)} wide />
              <DetailValue
                label="Módulos habilitados"
                value={formatEnabledFeatures(detail.featuresSnapshot)}
                wide
              />
            </DetailSection>

            <section className="space-y-3 rounded-xl border border-border p-4">
              <h3 className="font-semibold">Produtos contratados</h3>
              {detail.compositionSnapshot == null ? (
                <p className="text-sm text-muted-foreground">
                  Composição original não registrada neste contrato legado. O catálogo atual não
                  será utilizado para reconstruí-la.
                </p>
              ) : detail.compositionSnapshot.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Nenhum produto incluído na composição registrada.
                </p>
              ) : (
                detail.compositionSnapshot.map((product) => (
                  <div key={product.productId} className="rounded-lg border border-border p-3">
                    <h4 className="font-medium">{product.productName}</h4>
                    <div className="mt-2 space-y-1 text-sm">
                      {product.items.map((item) => (
                        <div key={item.itemId} className="flex flex-wrap justify-between gap-2">
                          <span>
                            {item.itemName}
                            {" · "}
                            {item.quantity}
                          </span>
                          <span>
                            {formatPlatformCurrency(item.referencePriceCents)}
                            {" · Total"} {formatPlatformCurrency(item.totalCents)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              )}
              <p className="text-xs text-muted-foreground">
                Revisão contratual: {detail.revision ?? 0}
              </p>
              {!editing ? (
                <CentralAction permission="platform.subscriptions.update">
                  <Button variant="secondary" onClick={() => setEditing(true)}>
                    Alterar plano contratado
                  </Button>
                </CentralAction>
              ) : (
                <div className="space-y-3">
                  <Field label="Novo plano">
                    <Select
                      value={nextPlanId}
                      onChange={(e) => {
                        setNextPlanId(e.target.value);
                        setConfirmed(false);
                      }}
                    >
                      <option value={detail.plan.id}>
                        {detail.plan.name}
                        {" (vínculo atual)"}
                      </option>
                      {plans
                        .filter((plan) => plan.status === "ACTIVE" && plan.id !== detail.plan.id)
                        .map((plan) => (
                          <option key={plan.id} value={plan.id}>
                            {plan.name}
                          </option>
                        ))}
                    </Select>
                  </Field>
                  <Field label="Motivo da alteração">
                    <Textarea
                      value={changeReason}
                      onChange={(e) => setChangeReason(e.target.value)}
                    />
                  </Field>
                  <label className="flex items-start gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={confirmed}
                      onChange={(e) => setConfirmed(e.target.checked)}
                    />
                    Confirmo a substituição dos produtos e limites contratados pela composição do
                    novo plano. Os valores negociados da assinatura serão preservados.
                  </label>
                  <div className="flex justify-end gap-2">
                    <CentralAction permission="platform.subscriptions.update">
                      <Button
                        variant="secondary"
                        disabled={saving}
                        onClick={() => setEditing(false)}
                      >
                        Cancelar
                      </Button>
                    </CentralAction>
                    <Button
                      disabled={
                        saving ||
                        !confirmed ||
                        !changeReason.trim() ||
                        !nextPlanId ||
                        nextPlanId === detail.plan.id
                      }
                      onClick={() => void changeContract()}
                    >
                      {saving ? "Salvando..." : "Confirmar alteração"}
                    </Button>
                  </div>
                </div>
              )}
            </section>

            <DetailSection title="Assinatura" subtitle="Período, situação e valores contratados.">
              <DetailValue label="Status" value={<StatusBadge status={detail.status} />} />
              <DetailValue
                label="Tenant"
                value={
                  detail.tenant
                    ? `${detail.tenant.slug} · ${detail.tenant.status}`
                    : normalizeSubscriptionStatus(detail.status) === "CANCELLED"
                      ? "Excluída após cancelamento"
                      : "Ainda não criada"
                }
              />
              <DetailValue label="Início" value={formatOptionalDateTime(detail.startsAt)} />
              <DetailValue
                label="Fim do período"
                value={
                  detail.indefinite
                    ? "Indeterminado"
                    : formatOptionalDateTime(detail.currentPeriodEnd)
                }
              />
              <DetailValue label="Trial até" value={formatOptionalDateTime(detail.trialEndsAt)} />
              <DetailValue
                label="Cancelada em"
                value={formatOptionalDateTime(detail.cancelledAt)}
              />
              <DetailValue label="Valor bruto" value={formatPlatformCurrency(gross)} />
              <DetailValue label="Desconto" value={formatPlatformCurrency(discount)} />
              <DetailValue
                label="Valor líquido"
                value={formatPlatformCurrency(Math.max(0, gross - discount))}
              />
              <DetailValue label="Cupom" value={detail.couponCode || "Não possui"} />
              <DetailValue
                label="Criada em"
                value={formatOptionalDateTime(detail.createdAt ?? null)}
              />
              <DetailValue label="Atualizada em" value={formatOptionalDateTime(detail.updatedAt)} />
              <DetailValue
                label="Motivo da suspensão"
                value={detail.suspensionReason || "Não informado"}
                wide
              />
              <DetailValue label="Nota" value={detail.notes || "Sem nota"} wide />
            </DetailSection>

            <section className="rounded-xl border border-border bg-card">
              <div className="border-b border-border px-4 py-3">
                <h3 className="font-semibold">Financeiro</h3>
                <p className="text-xs text-muted-foreground">Faturas vinculadas à assinatura.</p>
              </div>
              <div className="overflow-x-auto">
                <DataTable className="w-full min-w-[780px] text-sm">
                  <DataTableHead className="bg-surface-1 text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                    <DataTableRow>
                      <DataTableHeaderCell
                        className="px-4 py-3"
                        aria-sort={columnSortAria(invoiceSort, "Fatura")}
                      >
                        <ColumnSortButton
                          label="Fatura"
                          direction={
                            invoiceSort?.field === "Fatura" ? invoiceSort.direction : undefined
                          }
                          onClick={() =>
                            setInvoiceSort((previous) => nextColumnSort(previous, "Fatura"))
                          }
                        />
                      </DataTableHeaderCell>
                      <DataTableHeaderCell aria-sort={columnSortAria(invoiceSort, "Referência")}>
                        <ColumnSortButton
                          label="Referência"
                          direction={
                            invoiceSort?.field === "Referência" ? invoiceSort.direction : undefined
                          }
                          onClick={() =>
                            setInvoiceSort((previous) => nextColumnSort(previous, "Referência"))
                          }
                        />
                      </DataTableHeaderCell>
                      <DataTableHeaderCell aria-sort={columnSortAria(invoiceSort, "Vencimento")}>
                        <ColumnSortButton
                          label="Vencimento"
                          direction={
                            invoiceSort?.field === "Vencimento" ? invoiceSort.direction : undefined
                          }
                          onClick={() =>
                            setInvoiceSort((previous) => nextColumnSort(previous, "Vencimento"))
                          }
                        />
                      </DataTableHeaderCell>
                      <DataTableHeaderCell
                        className="text-right"
                        aria-sort={columnSortAria(invoiceSort, "Total")}
                      >
                        <ColumnSortButton
                          label="Total"
                          direction={
                            invoiceSort?.field === "Total" ? invoiceSort.direction : undefined
                          }
                          onClick={() =>
                            setInvoiceSort((previous) => nextColumnSort(previous, "Total"))
                          }
                        />
                      </DataTableHeaderCell>
                      <DataTableHeaderCell
                        className="text-right"
                        aria-sort={columnSortAria(invoiceSort, "Pago")}
                      >
                        <ColumnSortButton
                          label="Pago"
                          direction={
                            invoiceSort?.field === "Pago" ? invoiceSort.direction : undefined
                          }
                          onClick={() =>
                            setInvoiceSort((previous) => nextColumnSort(previous, "Pago"))
                          }
                        />
                      </DataTableHeaderCell>
                      <DataTableHeaderCell
                        className="text-center"
                        aria-sort={columnSortAria(invoiceSort, "Liberada")}
                      >
                        <ColumnSortButton
                          label="Liberada"
                          direction={
                            invoiceSort?.field === "Liberada" ? invoiceSort.direction : undefined
                          }
                          onClick={() =>
                            setInvoiceSort((previous) => nextColumnSort(previous, "Liberada"))
                          }
                        />
                      </DataTableHeaderCell>
                      <DataTableHeaderCell aria-sort={columnSortAria(invoiceSort, "Status")}>
                        <ColumnSortButton
                          label="Status"
                          direction={
                            invoiceSort?.field === "Status" ? invoiceSort.direction : undefined
                          }
                          onClick={() =>
                            setInvoiceSort((previous) => nextColumnSort(previous, "Status"))
                          }
                        />
                      </DataTableHeaderCell>
                    </DataTableRow>
                  </DataTableHead>
                  <DataTableBody>
                    {orderedInvoices.map((invoice) => (
                      <DataTableRow key={invoice.id} className="border-t border-border/70">
                        <DataTableCell className="px-4 py-3 font-medium">
                          {invoice.number}
                        </DataTableCell>
                        <DataTableCell>{invoice.reference || "—"}</DataTableCell>
                        <DataTableCell>{formatOptionalDateTime(invoice.dueAt)}</DataTableCell>
                        <DataTableCell className="text-right">
                          {formatPlatformCurrency(invoice.totalCents)}
                        </DataTableCell>
                        <DataTableCell className="text-right">
                          {formatPlatformCurrency(invoice.paidCents)}
                        </DataTableCell>
                        <DataTableCell className="text-center">
                          {invoice.released ? "Sim" : "Não"}
                        </DataTableCell>
                        <DataTableCell>{invoiceStatusLabel(invoice.status)}</DataTableCell>
                      </DataTableRow>
                    ))}
                  </DataTableBody>
                </DataTable>
                {!detail.invoices.length && (
                  <div className="p-6 text-center text-sm text-muted-foreground">
                    Nenhuma fatura gerada.
                  </div>
                )}
              </div>
            </section>
          </div>
          <div hidden={tab !== "history"} className="space-y-3">
            <section className="rounded-xl border border-border bg-card p-4">
              <h3 className="font-semibold">Revisões contratuais</h3>
              <div className="mt-3 space-y-3">
                {detail.revisions?.length ? (
                  detail.revisions.map((entry) => (
                    <div key={entry.id} className="rounded-lg border border-border p-3 text-sm">
                      <p className="font-medium">
                        Revisão {entry.number}
                        {" · "}
                        {formatOptionalDateTime(entry.createdAt)}
                      </p>
                      <p>{entry.reason}</p>
                      <p className="text-xs text-muted-foreground">
                        Responsável: {entry.actorUserId ?? "Não registrado"}
                      </p>
                      <details className="mt-2">
                        <summary className="cursor-pointer text-primary">
                          Ver composição registrada
                        </summary>
                        <RevisionSummary snapshot={entry.snapshot} />
                      </details>
                    </div>
                  ))
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Nenhuma revisão contratual registrada. Os eventos anteriores permanecem no
                    histórico.
                  </p>
                )}
              </div>
            </section>

            <section className="rounded-xl border border-border bg-card p-4">
              <h3 className="font-semibold">Histórico</h3>
              <p className="text-xs text-muted-foreground">Últimas movimentações da assinatura.</p>
              <div className="mt-3 space-y-3">
                {detail.history.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex gap-3 rounded-lg border border-border bg-surface-1 p-3"
                  >
                    <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-primary" />
                    <div className="min-w-0">
                      <div className="text-sm font-medium">
                        {entry.previousStatus ?? "Início"}
                        {" → "}
                        {entry.nextStatus ?? "Sem alteração"}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {entry.reason}
                        {" · "}
                        {formatOptionalDateTime(entry.createdAt)}
                      </div>
                    </div>
                  </div>
                ))}
                {!detail.history.length && (
                  <div className="text-sm text-muted-foreground">
                    Nenhuma movimentação registrada.
                  </div>
                )}
              </div>
            </section>
          </div>
        </div>
      )}
    </Modal>
  );
}

function DetailSection({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <h3 className="font-semibold">{title}</h3>
      <p className="text-xs text-muted-foreground">{subtitle}</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{children}</div>
    </section>
  );
}

function DetailValue({
  label,
  value,
  wide = false,
}: {
  label: string;
  value: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <div
      className={`rounded-lg border border-border bg-surface-1 px-3 py-2 ${wide ? "sm:col-span-2 lg:col-span-3" : ""}`}
    >
      <div className="text-[11px] uppercase tracking-widest text-muted-foreground">{label}</div>
      <div className="mt-1 break-words text-sm font-medium">{value}</div>
    </div>
  );
}

function formatOptionalDateTime(value: string | null) {
  return value ? formatSubscriptionDate(value) : "Não informado";
}

function formatKeyValues(values: Record<string, number>) {
  const entries = Object.entries(values);
  return entries.length
    ? entries.map(([key, value]) => `${key}: ${value}`).join(" · ")
    : "Sem limites";
}

function formatEnabledFeatures(values: Record<string, boolean>) {
  const enabled = Object.entries(values)
    .filter(([, value]) => value)
    .map(([key]) => key);
  return enabled.length ? enabled.join(" · ") : "Nenhum módulo habilitado";
}

function invoiceStatusLabel(status: string) {
  return (
    {
      DRAFT: "Rascunho",
      OPEN: "Em aberto",
      RELEASED: "Liberada",
      PAID: "Paga",
      OVERDUE: "Vencida",
      CANCELLED: "Cancelada",
    }[status] ?? status
  );
}

function StatusBadge({ status }: { status: string }) {
  const value = normalizeSubscriptionStatus(status);
  const cfg: Record<
    FlowStatus,
    { label: string; tone: "default" | "success" | "warning" | "info" | "destructive" | "brand" }
  > = {
    TRIALING: { label: "Trial", tone: "warning" },
    DRAFT: { label: "Em cadastro", tone: "info" },
    PENDING_FINANCE: { label: "Aguardando financeiro", tone: "brand" },
    FINANCE_RELEASED: { label: "Financeiro liberado", tone: "success" },
    ACTIVE: { label: "Ativo", tone: "success" },
    SUSPENDED: { label: "Suspensa", tone: "destructive" },
    CANCELLED: { label: "Cancelada", tone: "destructive" },
  };
  const toneClasses = {
    default: "border-border bg-surface-2 text-foreground",
    success: "border-success/30 bg-success/15 text-success",
    warning: "border-warning/30 bg-warning/15 text-warning",
    info: "border-info/30 bg-info/15 text-info",
    destructive: "border-destructive/30 bg-destructive/15 text-destructive",
    brand: "border-primary/30 bg-primary/15 text-primary",
  } as const;
  const selected = cfg[value];
  const statusClass =
    value === "SUSPENDED"
      ? "border-red-700/60 bg-red-600/25 text-red-700 dark:border-red-400/60 dark:bg-red-500/25 dark:text-red-300"
      : toneClasses[selected.tone];
  return (
    <span
      className={`inline-flex max-w-full items-center gap-1 whitespace-normal rounded-full border px-2 py-0.5 text-[11px] font-medium leading-4 ${statusClass}`}
    >
      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-current opacity-80" />
      <span className="min-w-0 text-center leading-tight">{selected.label}</span>
    </span>
  );
}
function Filter({
  label,
  children,
  className = "",
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div data-filter-field className={className}>
      <label className="mb-1 block text-xs font-medium text-muted-foreground">{label}</label>
      {children}
    </div>
  );
}
function ToggleLine({ value, onChange }: { value: boolean; onChange: (value: boolean) => void }) {
  return (
    <div className="flex min-h-10 items-center gap-3 rounded-lg border border-border bg-surface-1 px-3">
      <Switch checked={value} onCheckedChange={onChange} />
      <span className="text-sm">{value ? "Sim" : "Não"}</span>
    </div>
  );
}
function Money({
  value,
  disabled = false,
  invalid = false,
  onChange,
}: {
  value: string;
  disabled?: boolean;
  invalid?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <div
      aria-invalid={invalid}
      className={`flex overflow-hidden rounded-lg border border-border bg-surface-1 ${requiredFieldClassName(invalid)}`}
    >
      <span className="flex items-center border-r border-border px-3 text-sm text-muted-foreground">
        R$
      </span>
      <Input
        inputMode="decimal"
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(maskPlatformMoney(e.target.value))}
        className="rounded-none border-0 bg-transparent"
      />
    </div>
  );
}

function normalizeSubscriptionStatus(status: string): FlowStatus {
  const aliases: Record<string, FlowStatus> = {
    TRIAL: "TRIALING",
    TRIALING: "TRIALING",
    DRAFT: "DRAFT",
    REGISTERING: "DRAFT",
    REGISTERED: "DRAFT",
    REGISTRATION: "DRAFT",
    PENDING_FINANCE: "PENDING_FINANCE",
    AWAITING_FINANCE: "PENDING_FINANCE",
    FINANCE_PENDING: "PENDING_FINANCE",
    FINANCE_RELEASED: "FINANCE_RELEASED",
    FINANCIAL_RELEASED: "FINANCE_RELEASED",
    ACTIVE: "ACTIVE",
    SUSPENDED: "SUSPENDED",
    CANCELLED: "CANCELLED",
    CANCELED: "CANCELLED",
  };
  return aliases[status] ?? "DRAFT";
}
function validateImmediateAction(status: FlowStatus, action: "finance" | "activate") {
  if (action === "finance")
    return status === "DRAFT" || status === "TRIALING" ? null : "Financeiro já gerado.";
  if (status === "SUSPENDED" || status === "CANCELLED") return null;
  if (status === "DRAFT" || status === "TRIALING") return "Financeiro ainda não gerado.";
  if (status === "PENDING_FINANCE")
    return "Assinatura não pode ser ativada porque o financeiro ainda não está liberado.";
  if (status === "ACTIVE") return "A assinatura já está ativa e não pode ser ativada novamente.";
  return status === "FINANCE_RELEASED" ? null : "A ativação não é permitida no status atual.";
}
function getClient(
  row: PlatformSubscription,
  clients: Map<string, NonNullable<PlatformSubscription["client"]>>,
) {
  const client = row.client?.id ? clients.get(row.client.id) : undefined;
  return {
    document: row.client?.document ?? client?.document ?? "",
    phone: row.client?.phone ?? client?.phone ?? "",
    name: row.client?.name ?? client?.name ?? row.tenant?.name ?? "Cliente não informado",
    responsibleName: row.client?.responsibleName ?? client?.responsibleName ?? "Não informado",
    responsibleEmail: row.client?.responsibleEmail ?? client?.responsibleEmail ?? "",
    city: row.client?.city ?? client?.city ?? row.tenant?.platformClient?.city ?? "",
    state: row.client?.state ?? client?.state ?? row.tenant?.platformClient?.state ?? "",
  };
}
function normalize(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}
function periodRange(period: Period, customStart: string, customEnd: string) {
  if (period === "all") return { from: 0, to: 0 };
  if (period === "custom")
    return {
      from: customStart ? new Date(`${customStart}T00:00:00`).getTime() : 0,
      to: customEnd ? new Date(`${customEnd}T23:59:59.999`).getTime() : 0,
    };
  const dates = datesForOperationalPeriod(period);
  return {
    from: new Date(`${dates.start}T00:00:00`).getTime(),
    to: new Date(`${dates.end}T23:59:59.999`).getTime(),
  };
}
function dateValue(value: number) {
  if (!value) return "";
  const date = new Date(value);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function formatSubscriptionDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const formattedDate = new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "America/Sao_Paulo",
  }).format(date);
  const formattedTime = new Intl.DateTimeFormat("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "America/Sao_Paulo",
  }).format(date);
  return `${formattedDate} ${formattedTime}`;
}

function SelectedPlanSummary({ plan }: { plan?: PlatformPlan }) {
  return (
    <section className="min-w-0 rounded-xl border border-border p-3">
      <h3 className="mb-3 font-semibold">Resumo do plano selecionado</h3>
      {!plan ? (
        <p className="text-sm text-muted-foreground">Selecione um plano.</p>
      ) : (
        <>
          <div className="rounded-xl border border-border bg-surface-1 p-3">
            <div className="flex items-start justify-between gap-3">
              <h4 className="text-lg font-semibold">{plan.name}</h4>
              <Badge tone="success">Ativo</Badge>
            </div>
            {plan.description && (
              <p className="mt-2 text-sm text-muted-foreground">{plan.description}</p>
            )}
            <div className="mt-3 grid grid-cols-2 gap-3 border-t border-border pt-3">
              <div>
                <p className="text-xs text-muted-foreground">Total do plano (referência)</p>
                <p className="font-semibold">
                  {plan.composition?.length
                    ? formatPlatformCurrency(
                        plan.composition.reduce((sum, p) => sum + p.totalCents, 0),
                      )
                    : "Não registrado"}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Valor do plano</p>
                <p className="text-xl font-semibold">
                  {formatPlatformCurrency(plan.priceCents ?? 0)}
                </p>
              </div>
            </div>
          </div>
          <h4 className="my-3 font-semibold">Produtos do plano</h4>
          {!plan.composition?.length && (
            <p className="text-sm text-muted-foreground">Composição não registrada neste plano.</p>
          )}
          <div className="space-y-3">
            {plan.composition?.map((product) => (
              <details
                key={product.productId}
                className="overflow-hidden rounded-xl border border-border"
              >
                <summary className="cursor-pointer bg-surface-1 p-3 font-medium">
                  <CatalogIcon name={product.icon} className="mr-2 inline h-6 w-6" />
                  {product.productName}
                </summary>
                <div className="p-3">
                  <div className="mb-2 grid grid-cols-[1fr_auto_auto] gap-3 text-xs text-muted-foreground">
                    <span>Item</span>
                    <span>Limite</span>
                    <span>Vlr. Referência</span>
                  </div>
                  {product.items.map((item) => (
                    <div
                      key={item.itemId}
                      className="grid grid-cols-[1fr_auto_auto] gap-3 border-b border-border py-2 text-sm"
                    >
                      <span>
                        <CatalogIcon name={item.icon} className="mr-2 inline h-4 w-4" />
                        {item.itemName}
                      </span>
                      <span>{item.quantity}</span>
                      <span>{formatPlatformCurrency(item.referencePriceCents)}</span>
                    </div>
                  ))}
                  <p className="mt-3 text-right text-sm font-semibold">
                    {"Total: "}
                    {formatPlatformCurrency(product.totalCents)}
                  </p>
                </div>
              </details>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

// Financial clearance enables activation without rewriting the subscription's operational state.
function activationStatus(row: PlatformSubscription): FlowStatus {
  const status = normalizeSubscriptionStatus(row.status);
  if (["ACTIVE", "SUSPENDED", "CANCELLED"].includes(status)) return status;
  const ready =
    row.financialActivationAllowed ??
    (row.latestInvoice ? ["PAID", "RELEASED"].includes(row.latestInvoice.status) : false);
  return ready ? "FINANCE_RELEASED" : status === "FINANCE_RELEASED" ? "PENDING_FINANCE" : status;
}
