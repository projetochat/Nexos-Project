import { matchesSearch as searchTextMatches } from "@/lib/search-text";
import { RecordActionGroup } from "@/components/trixus-library/record-action-group";
import { FinancialDetailView } from "@/modules/financial-ledger/detail-view";
import { FinancialWorkspace } from "@/modules/financial-ledger/workspace";
import { RecordCard } from "@/components/trixus-library";
import { SearchableSelect } from "@/components/searchable-select";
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
import { RefreshButton, RefreshContent, useManualRefresh } from "@/components/trixus-library";
import { RecordActionsHeader } from "@/components/trixus-library";
import { FilterGrid } from "@/components/trixus-library";
import { ExportExcelButton } from "@/components/trixus-library";
import { IndicatorCard } from "@/components/trixus-library";
import { registrationSaveLabel } from "@/lib/registration-button";
import { redirect as rootScreenRedirect } from "@tanstack/react-router";
import { CentralAction } from "@/components/central-action";
import * as React from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock3,
  Eye,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  Receipt,
  Trash2,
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
import { ConfirmDialog, Modal } from "@/components/trixus-library";
import { DashboardDateInput } from "@/components/dashboard-filters";
import { ClearFiltersButton } from "@/components/trixus-library";
import { GridPaginationFooter } from "@/components/trixus-library";
import { useIsMobile } from "@/hooks/use-mobile";
import { invoiceMatchesDatePeriod, type InvoiceDateBasis } from "@/lib/invoice-date-filter";
import { fmtDate } from "@/lib/format";
import { DASHBOARD_PERIOD_OPTIONS, datesForOperationalPeriod } from "@/lib/operational-filters";
import {
  formatPlatformCurrency,
  formatPlatformMoneyInput,
  maskPlatformMoney,
  parsePlatformMoneyToCents,
} from "@/lib/platform-field-formats";
import { requiredFieldClassName, showRequiredFieldsToast } from "@/lib/required-fields";
import {
  platformApi,
  type OperationalPeriod,
  type PlatformInvoice,
  type PlatformSubscription,
} from "@/lib/trixus-api";

export const Route = createFileRoute("/admin/financeiro")({
  beforeLoad: ({ search }) => {
    throw rootScreenRedirect({
      to: "/assinaturas/financeiro",
      search: search as never,
      replace: true,
    });
  },
  head: () => ({ meta: [{ title: "Trixus | App" }] }),
  component: FinanceiroAdmin,
});

type FinanceInvoice = PlatformInvoice & {
  paidCents?: number;
  released?: boolean;
};

type FinancePeriod = OperationalPeriod | "all";

type FinanceSubscription = Omit<PlatformSubscription, "tenant"> & {
  tenant: PlatformSubscription["tenant"] | null;
};

type FinanceApi = typeof platformApi & {
  updateInvoice: (id: string, data: Record<string, unknown>) => Promise<PlatformInvoice>;
  deleteInvoice: (id: string) => Promise<{ id: string; deleted: boolean }>;
};

export function FinanceiroAdmin() {
  return <FinancialWorkspace />;
}

function LegacyFinanceiroAdmin() {
  const manualRefresh = useManualRefresh();
  const isMobile = useIsMobile();
  const [viewMode, setViewMode] = React.useState<"cards" | "list">("list");
  const viewModeTouched = React.useRef(false);
  const [q, setQ] = React.useState("");
  const [invoiceNumber, setInvoiceNumber] = React.useState("");
  const [status, setStatus] = React.useState("");
  const [dateBasis, setDateBasis] = React.useState<InvoiceDateBasis>("issued");
  const [period, setPeriod] = React.useState<FinancePeriod>("today");
  const [startDate, setStartDate] = React.useState(() => datesForOperationalPeriod("today").start);
  const [endDate, setEndDate] = React.useState(() => datesForOperationalPeriod("today").end);
  const [rows, setRows] = React.useState<PlatformInvoice[]>([]);
  const [error, setError] = React.useState<string | null>(null);
  const [exportLoads, setExportLoads] = React.useState(0);
  const [hasLoaded, setHasLoaded] = React.useState(false);
  const [subscriptions, setSubscriptions] = React.useState<PlatformSubscription[]>([]);
  const [creating, setCreating] = React.useState(false);
  const [viewing, setViewing] = React.useState<PlatformInvoice | null>(null);
  const [editing, setEditing] = React.useState<PlatformInvoice | null>(null);
  const [removing, setRemoving] = React.useState<PlatformInvoice | null>(null);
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
      platformApi.invoices({ pageSize: 100 }),
      platformApi.subscriptions({ pageSize: 100 }),
    ])
      .then(([invoices, subscriptionList]) => {
        setRows(invoices.items);
        setSubscriptions(
          subscriptionList.items.filter((item) =>
            [
              "REGISTERING",
              "TRIALING",
              "AWAITING_FINANCE",
              "FINANCE_RELEASED",
              "ACTIVE",
              "PAST_DUE",
              "SUSPENDED",
            ].includes(item.status),
          ),
        );
      })
      .catch((err) => {
        setError((err as Error).message);
        if (propagate) throw err;
      })
      .finally(() => {
        setHasLoaded(true);
        setExportLoads((n) => Math.max(0, n - 1));
      });
  }, []);

  React.useEffect(() => void load(), [load]);

  const normalizedQuery = q.trim().toLowerCase();
  const filtered = rows.filter((row) => {
    const matchesPeriod = invoiceMatchesDatePeriod(row, dateBasis, startDate, endDate);

    return (
      (!normalizedQuery ||
        searchTextMatches(
          `${row.number} ${invoiceClientName(row)} ${row.reference ?? ""}`.toLowerCase(),
          normalizedQuery,
        )) &&
      (!invoiceNumber || row.number.toLowerCase().includes(invoiceNumber.trim().toLowerCase())) &&
      (!status || row.status === status) &&
      matchesPeriod
    );
  });

  const metrics = {
    total: filtered,
    open: filtered.filter((row) => row.status === "OPEN"),
    paid: filtered.filter((row) => ["PAID", "RELEASED"].includes(row.status)),
    overdue: filtered.filter((row) => row.status === "OVERDUE"),
    void: filtered.filter((row) => row.status === "VOID"),
  };
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const pagedRows = filtered.slice((page - 1) * pageSize, page * pageSize);
  const hasActiveFilters = Boolean(
    q || invoiceNumber || status || dateBasis !== "issued" || period !== "today",
  );

  function clearFilters() {
    setQ("");
    setInvoiceNumber("");
    setStatus("");
    setDateBasis("issued");
    setPeriod("today");
    setStartDate(datesForOperationalPeriod("today").start);
    setEndDate(datesForOperationalPeriod("today").end);
    setPage(1);
  }

  React.useEffect(
    () => setPage(1),
    [q, invoiceNumber, status, dateBasis, startDate, endDate, pageSize],
  );
  React.useEffect(() => setPage((current) => Math.min(current, totalPages)), [totalPages]);

  const paginationFooter = (
    <GridPaginationFooter
      visible={pagedRows.length}
      total={filtered.length}
      page={page}
      totalPages={totalPages}
      pageSize={pageSize}
      onPage={(nextPage) => setPage(nextPage)}
      onPageSize={(nextPageSize) => setPageSize(nextPageSize)}
      ariaLabelPrefix="faturas"
    />
  );

  return (
    <AdminContainer>
      <SectionHeader
        title="Financeiro"
        subtitle="Gestão de faturas, pagamentos e recebimentos da plataforma."
        subtitleClassName="hidden md:block"
        actions={
          <>
            <CentralAction permission="platform.subscriptions.read">
              <RefreshButton
                refresh={manualRefresh}
                fetching={exportLoads > 0}
                onRefresh={() => load(true)}
              />
            </CentralAction>
            <CentralAction permission="platform.subscriptions.create">
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  setCreating(true);
                }}
              >
                <Plus className="h-3.5 w-3.5" /> Nova Fatura
              </Button>
            </CentralAction>
          </>
        }
      />

      <Card>
        <FilterGrid
          className={`grid gap-3 md:grid-cols-2 ${
            hasActiveFilters ? "xl:grid-cols-[repeat(8,minmax(0,1fr))_auto]" : "xl:grid-cols-8"
          }`}
          data-platform-filter-grid
        >
          <div className="xl:col-span-2">
            <Field label="Busca" asLabel={false}>
              <SearchInput
                value={q}
                onChange={setQ}
                placeholder="Buscar por cliente, número da fatura ou referência..."
              />
            </Field>
          </div>
          <div className="hidden md:block">
            <Field label="Nº da Fatura">
              <Input
                value={invoiceNumber}
                onChange={(event) => setInvoiceNumber(event.target.value)}
                placeholder="Ex.: 12345"
              />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3 md:contents">
            <Field label="Situação">
              <Select value={status} onChange={(event) => setStatus(event.target.value)}>
                <option value="">Todas</option>
                <option value="OPEN">Em aberto</option>
                <option value="PAID">Paga</option>
                <option value="OVERDUE">Vencida</option>
                <option value="VOID">Cancelada</option>
                <option value="RELEASED">Liberada</option>
              </Select>
            </Field>
            <Field label="Filtrar por">
              <Select
                value={dateBasis}
                onChange={(event) => setDateBasis(event.target.value as InvoiceDateBasis)}
              >
                <option value="issued">Data de emissão</option>
                <option value="due">Data de vencimento</option>
              </Select>
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3 md:contents">
            <Field label="Período">
              <Select
                value={period}
                onChange={(event) => {
                  const nextPeriod = event.target.value as FinancePeriod;
                  setPeriod(nextPeriod);
                  if (nextPeriod === "all") {
                    setStartDate("");
                    setEndDate("");
                  } else if (nextPeriod !== "custom") {
                    const dates = datesForOperationalPeriod(nextPeriod);
                    setStartDate(dates.start);
                    setEndDate(dates.end);
                  }
                }}
              >
                {DASHBOARD_PERIOD_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3 md:contents">
            <Field label="Dt. Inicial">
              <DashboardDateInput
                value={startDate}
                readOnly={period !== "custom"}
                mobilePlaceholder={period === "all" ? "dd/mm/aaaa" : undefined}
                onChange={setStartDate}
              />
            </Field>
            <Field label="Dt. Final">
              <DashboardDateInput
                value={endDate}
                readOnly={period !== "custom"}
                mobilePlaceholder={period === "all" ? "dd/mm/aaaa" : undefined}
                onChange={setEndDate}
              />
            </Field>
          </div>
          {hasActiveFilters && (
            <div className="col-span-2 flex justify-end xl:col-span-1 xl:items-end">
              <ClearFiltersButton onClick={clearFilters} />
            </div>
          )}
        </FilterGrid>
      </Card>

      <RefreshContent refreshing={manualRefresh.refreshing}>
        <div className="mt-3 grid grid-cols-2 gap-3 xl:grid-cols-5">
          <Metric label="Total de faturas" rows={metrics.total} icon={Receipt} tone="primary" />
          <Metric label="Em aberto" rows={metrics.open} icon={Clock3} tone="info" />
          <Metric label="Pagas" rows={metrics.paid} icon={CheckCircle2} tone="success" />
          <Metric label="Vencidas" rows={metrics.overdue} icon={AlertTriangle} tone="warning" />
          <Metric label="Canceladas" rows={metrics.void} icon={Ban} tone="destructive" />
        </div>

        <div
          data-listing-toolbar
          className="mt-3 hidden justify-end gap-1 md:flex"
          aria-label="Visualização das faturas"
        >
          <ExportExcelButton
            fileName="financeiro"
            headers={[
              "Fatura",
              "Cliente",
              "Referência",
              "Vencimento",
              "Valor bruto",
              "Desconto",
              "Valor líquido",
              "Situação",
            ]}
            rows={pagedRows.map((row) => [
              row.number,
              invoiceClientName(row),
              row.reference,
              formatInvoiceDueDate(row.dueAt),
              formatPlatformCurrency(row.subtotalCents),
              formatPlatformCurrency(row.discountCents),
              formatPlatformCurrency(row.totalCents),
              row.status,
            ])}
            disabled={exportLoads > 0 || Boolean(error)}
          />
          <PresentationToggleButton
            mode="cards"
            data-presentation-toggle
            type="button"
            variant={viewMode === "cards" ? "primary" : "secondary"}
            size="icon"
            aria-label="Visualizar faturas em cards"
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
            aria-label="Visualizar faturas em lista"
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
                icon={<Receipt className="h-5 w-5" />}
                title="Nenhuma fatura encontrada"
                description="Ajuste os filtros para consultar as faturas."
              />
            </div>
          ) : null
        ) : (
          <>
            <div
              data-platform-card-shell
              className={viewMode === "cards" ? "mt-3 space-y-3" : "hidden"}
            >
              <div data-platform-mobile-list className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {pagedRows.map((row) => (
                  <RecordCard
                    surface={false}
                    as="article"
                    key={row.id}
                    className="rounded-xl border border-border bg-surface-1 p-4"
                  >
                    <div className="flex items-start">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <h2 className="truncate font-semibold">{invoiceClientName(row)}</h2>
                            <p className="truncate font-mono text-xs text-muted-foreground">
                              {row.number}
                            </p>
                          </div>
                          <InvoiceStatus status={row.status} />
                        </div>
                        <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-3 border-y border-border/70 py-3 text-sm">
                          <MobileInvoiceDetail
                            label="Plano"
                            value={row.subscription?.plan?.name ?? "Não informado"}
                          />
                          <MobileInvoiceDetail
                            label="Vencimento"
                            value={formatInvoiceDueDate(row.dueAt)}
                          />
                          <MobileInvoiceDetail
                            label="Valor bruto"
                            value={formatPlatformCurrency(row.subtotalCents)}
                          />
                          <MobileInvoiceDetail
                            label="Desconto"
                            value={formatPlatformCurrency(row.discountCents)}
                          />
                          <MobileInvoiceDetail
                            label="Valor líquido"
                            value={formatPlatformCurrency(row.totalCents)}
                          />
                          <MobileInvoiceDetail
                            label="Valor pago"
                            value={formatPlatformCurrency((row as FinanceInvoice).paidCents ?? 0)}
                          />
                        </dl>
                        <InvoiceActions
                          placement="card"
                          row={row}
                          onView={() => setViewing(row)}
                          onEdit={() => setEditing(row)}
                          onRemove={() => setRemoving(row)}
                        />
                      </div>
                    </div>
                  </RecordCard>
                ))}
              </div>
              <div
                className="overflow-hidden rounded-xl border border-border"
                data-platform-card-pagination
              >
                {paginationFooter}
              </div>
            </div>
            <div data-platform-desktop-table className={viewMode === "list" ? "mt-3" : "hidden"}>
              <Card className="overflow-hidden p-0" padding={false}>
                <div className="overflow-x-auto">
                  <DataTable className="w-full min-w-[1260px] table-fixed text-sm">
                    <colgroup>
                      <col className="w-[14%]" />
                      <col className="w-[13%]" />
                      <col className="w-[10%]" />
                      <col className="w-[10%]" />
                      <col className="w-[10%]" />
                      <col className="w-[10%]" />
                      <col className="w-[10%]" />
                      <col className="w-[12%]" />
                      <col className="w-[11%]" />
                    </colgroup>
                    <DataTableHead className="bg-surface-2">
                      <DataTableRow className="border-b border-border text-left text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        <DataTableHeaderCell className="px-4 py-3">Número</DataTableHeaderCell>
                        <DataTableHeaderCell className="px-2 py-3">Cliente</DataTableHeaderCell>
                        <DataTableHeaderCell className="px-2 py-3">Plano</DataTableHeaderCell>
                        <DataTableHeaderCell className="px-2 py-3">Vencimento</DataTableHeaderCell>
                        <DataTableHeaderCell className="px-2 py-3 text-right">
                          Vlr. Bruto
                        </DataTableHeaderCell>
                        <DataTableHeaderCell className="px-2 py-3 text-right">
                          Vlr. Líquido
                        </DataTableHeaderCell>
                        <DataTableHeaderCell className="whitespace-nowrap px-2 py-3 text-right">
                          Vlr. Pago
                        </DataTableHeaderCell>
                        <DataTableHeaderCell className="whitespace-nowrap px-2 py-3 text-center">
                          Status
                        </DataTableHeaderCell>
                        <RecordActionsHeader className="px-2 py-3 text-center">
                          Ações
                        </RecordActionsHeader>
                      </DataTableRow>
                    </DataTableHead>
                    <DataTableBody>
                      {pagedRows.map((row) => (
                        <DataTableRow
                          key={row.id}
                          className="border-b border-border/60 hover:bg-surface-1"
                        >
                          <DataTableCell
                            className="truncate px-4 py-3 font-mono"
                            title={row.number}
                          >
                            {row.number}
                          </DataTableCell>
                          <DataTableCell className="min-w-0 px-2 py-3">
                            <div className="truncate font-medium" title={invoiceClientName(row)}>
                              {invoiceClientName(row)}
                            </div>
                            <div className="truncate text-xs text-muted-foreground">
                              {invoiceClientLocation(row)}
                            </div>
                          </DataTableCell>
                          <DataTableCell className="truncate px-2 py-3 text-muted-foreground">
                            {row.subscription?.plan?.name ?? "Não informado"}
                          </DataTableCell>
                          <DataTableCell className="whitespace-nowrap px-2 py-3">
                            {formatInvoiceDueDate(row.dueAt)}
                          </DataTableCell>
                          <DataTableCell className="whitespace-nowrap px-2 py-3 text-right font-medium">
                            {formatPlatformCurrency(row.subtotalCents)}
                          </DataTableCell>
                          <DataTableCell className="whitespace-nowrap px-2 py-3 text-right font-medium">
                            {formatPlatformCurrency(row.totalCents)}
                          </DataTableCell>
                          <DataTableCell className="whitespace-nowrap px-2 py-3 text-right font-medium">
                            {formatPlatformCurrency((row as FinanceInvoice).paidCents ?? 0)}
                          </DataTableCell>
                          <DataTableCell className="whitespace-nowrap px-2 py-3 text-center">
                            <InvoiceStatus status={row.status} />
                          </DataTableCell>
                          <DataTableCell className="px-2 py-3 text-center">
                            <InvoiceActions
                              row={row}
                              onView={() => setViewing(row)}
                              onEdit={() => setEditing(row)}
                              onRemove={() => setRemoving(row)}
                            />
                          </DataTableCell>
                        </DataTableRow>
                      ))}
                    </DataTableBody>
                  </DataTable>
                </div>
                {paginationFooter}
              </Card>
            </div>
          </>
        )}
      </RefreshContent>
      <InvoiceForm
        open={creating}
        initial={null}
        subscriptions={subscriptions}
        onClose={() => {
          setCreating(false);
        }}
        onSaved={() => {
          setCreating(false);
          load();
        }}
      />
      <InvoiceView invoice={viewing} onClose={() => setViewing(null)} />
      <InvoiceForm
        open={Boolean(editing)}
        initial={editing}
        subscriptions={subscriptions}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          load();
        }}
      />
      <ConfirmDialog
        open={Boolean(removing)}
        onClose={() => setRemoving(null)}
        title="Excluir fatura"
        description="A fatura será cancelada e permanecerá disponível para auditoria."
        confirmLabel="Excluir"
        destructive
        onConfirm={() => {
          if (!removing) return;
          (platformApi as FinanceApi)
            .deleteInvoice(removing.id)
            .then(() => {
              setRemoving(null);
              load();
            })
            .catch((error) => toast.error((error as Error).message));
        }}
      />
    </AdminContainer>
  );
}

export function InvoiceForm({
  open,
  initial,
  subscriptions,
  onClose,
  onSaved,
}: {
  open: boolean;
  initial: PlatformInvoice | null;
  subscriptions: PlatformSubscription[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const clients = React.useMemo(() => {
    const unique = new Map<string, { id: string; name: string }>();
    subscriptions.forEach((rawItem) => {
      const item = rawItem as unknown as FinanceSubscription;
      const client = item.client ?? item.tenant;
      if (client) unique.set(client.id, { id: client.id, name: client.name });
    });
    return [...unique.values()].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  }, [subscriptions]);
  const [customerQuery, setCustomerQuery] = React.useState("");
  const [planQuery, setPlanQuery] = React.useState("");
  const [tenantId, setTenantId] = React.useState("");
  const [subscriptionId, setSubscriptionId] = React.useState("");
  const [amount, setAmount] = React.useState("0,00");
  const [discount, setDiscount] = React.useState("0,00");
  const [hasCoupon, setHasCoupon] = React.useState(false);
  const [paid, setPaid] = React.useState("0,00");
  const [released, setReleased] = React.useState(false);
  const [dueAt, setDueAt] = React.useState("");
  const [referenceDate, setReferenceDate] = React.useState("");
  const [reference, setReference] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [errors, setErrors] = React.useState<Record<string, boolean>>({});
  const [saving, setSaving] = React.useState(false);
  const availableSubscriptions = subscriptions.filter((rawItem) => {
    const item = rawItem as unknown as FinanceSubscription;
    return (item.client?.id ?? item.tenant?.id) === tenantId;
  });

  React.useEffect(() => {
    if (!open) return;
    setErrors({});
    setCustomerQuery("");
    setPlanQuery("");
    const first = initial?.subscription
      ? subscriptions.find((item) => item.id === initial.subscription?.id)
      : subscriptions[0];
    const financeFirst = first as unknown as FinanceSubscription | undefined;
    setTenantId(financeFirst?.client?.id ?? financeFirst?.tenant?.id ?? "");
    setSubscriptionId(first?.id ?? "");
    setAmount(formatPlatformMoneyInput(initial?.subtotalCents ?? 0));
    setDiscount(formatPlatformMoneyInput(initial?.discountCents ?? 0));
    setHasCoupon(Boolean(initial?.discountCents));
    setPaid(formatPlatformMoneyInput((initial as FinanceInvoice | null)?.paidCents ?? 0));
    setReleased((initial as FinanceInvoice | null)?.released ?? false);
    setDueAt(
      initial?.dueAt
        ? new Date(initial.dueAt).toISOString().slice(0, 10)
        : new Date(Date.now() + 7 * 24 * 60 * 60_000).toISOString().slice(0, 10),
    );
    setReferenceDate(
      initial?.referenceDate
        ? new Date(initial.referenceDate).toISOString().slice(0, 10)
        : new Date().toISOString().slice(0, 10),
    );
    setReference(initial?.reference ?? "");
    setNotes(initial?.notes ?? "");
  }, [initial, open, subscriptions]);

  const subtotalCents = parsePlatformMoneyToCents(amount);
  const discountCents = hasCoupon ? parsePlatformMoneyToCents(discount) : 0;
  const paidCents = parsePlatformMoneyToCents(paid);
  const totalCents = Math.max(0, subtotalCents - discountCents);

  React.useEffect(() => {
    setErrors((current) => {
      const next = { ...current };
      if (tenantId) delete next.tenantId;
      if (subscriptionId) delete next.subscriptionId;
      if (dueAt) delete next.dueAt;
      if (referenceDate) delete next.referenceDate;
      if (reference.trim()) delete next.reference;
      if (subtotalCents > 0) delete next.amount;
      return Object.keys(next).length === Object.keys(current).length ? current : next;
    });
  }, [dueAt, reference, referenceDate, subscriptionId, subtotalCents, tenantId]);

  function changeTenant(nextTenantId: string) {
    setPlanQuery("");
    const firstSubscription = subscriptions.find((rawItem) => {
      const item = rawItem as unknown as FinanceSubscription;
      return (item.client?.id ?? item.tenant?.id) === nextTenantId;
    });
    setTenantId(nextTenantId);
    setSubscriptionId(firstSubscription?.id ?? "");
  }

  async function save() {
    const subscription = subscriptions.find((item) => item.id === subscriptionId);
    const nextErrors: Record<string, boolean> = {
      ...(!tenantId ? { tenantId: true } : {}),
      ...(!subscription ? { subscriptionId: true } : {}),
      ...(!dueAt ? { dueAt: true } : {}),
      ...(!referenceDate ? { referenceDate: true } : {}),
      ...(!reference.trim() ? { reference: true } : {}),
    };
    if (Object.keys(nextErrors).length) {
      setErrors(nextErrors);
      showRequiredFieldsToast(
        [
          ["tenantId", "Cliente"],
          ["subscriptionId", "Plano"],
          ["dueAt", "Data de vencimento"],
          ["referenceDate", "Data de referência"],
          ["reference", "Referência"],
        ]
          .filter(([key]) => nextErrors[key])
          .map(([, label]) => label),
      );
      return;
    }
    if (!subscription) return;
    if (subtotalCents <= 0) {
      setErrors({ amount: true });
      toast.error("Informe um valor original válido.");
      return;
    }
    if (discountCents < 0 || discountCents > subtotalCents || paidCents > totalCents) {
      toast.error("Informe valores válidos para desconto e pagamento.");
      return;
    }

    setSaving(true);
    try {
      const financeSubscription = subscription as unknown as FinanceSubscription;
      const financialData = {
        subtotalCents,
        discountCents,
        paidCents,
        released,
        dueAt: new Date(`${dueAt}T12:00:00`).toISOString(),
        referenceDate: new Date(`${referenceDate}T12:00:00`).toISOString(),
        reference: reference.trim(),
        notes: notes.trim() || undefined,
      };
      if (initial) {
        await (platformApi as FinanceApi).updateInvoice(initial.id, financialData);
        toast.success("Fatura atualizada.");
      } else {
        const payload = {
          ...financialData,
          ...(financeSubscription.tenant?.id ? { tenantId: financeSubscription.tenant.id } : {}),
          subscriptionId: subscription.id,
        } as Parameters<typeof platformApi.createInvoice>[0];
        await platformApi.createInvoice(payload);
        toast.success("Fatura criada.");
      }
      onSaved();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={initial ? "Editar Fatura de Assinatura" : "Nova Fatura de Assinatura"}
      size="xl"
      footer={
        <>
          <Button variant="secondary" size="sm" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            variant="primary"
            className={initial ? "save-action-button" : undefined}
            disabled={saving}
            onClick={save}
          >
            {saving ? "Salvando..." : registrationSaveLabel(Boolean(initial))}
          </Button>
        </>
      }
    >
      <div className="financial-entry-form space-y-3">
        <section className="space-y-3 border-b border-border pb-3">
          <h3>Informações principais</h3>
          <div className="grid grid-cols-2 gap-3">
            <Field asLabel={false} label="Cliente *">
              <SearchableSelect
                label="Cliente"
                value={tenantId}
                query={customerQuery}
                onQuery={setCustomerQuery}
                options={clients.filter((item) => matchesInvoiceOption(item.name, customerQuery))}
                selectedName={clients.find((item) => item.id === tenantId)?.name}
                onChange={changeTenant}
                disabled={Boolean(initial)}
                placeholder="Buscar cliente..."
                invalid={Boolean(errors.tenantId)}
                className={requiredFieldClassName(Boolean(errors.tenantId))}
              />
            </Field>
            <Field asLabel={false} label="Plano *">
              <SearchableSelect
                label="Plano"
                value={subscriptionId}
                query={planQuery}
                onQuery={setPlanQuery}
                options={availableSubscriptions
                  .filter((item) => matchesInvoiceOption(item.plan.name, planQuery))
                  .map((item) => ({ id: item.id, name: item.plan.name }))}
                selectedName={
                  availableSubscriptions.find((item) => item.id === subscriptionId)?.plan.name
                }
                onChange={setSubscriptionId}
                disabled={Boolean(initial)}
                placeholder="Buscar plano..."
                invalid={Boolean(errors.subscriptionId)}
                className={requiredFieldClassName(Boolean(errors.subscriptionId))}
              />
            </Field>
          </div>
        </section>
        <section className="space-y-3 border-b border-border pb-3">
          <h3>Datas e referência</h3>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Data de vencimento *">
              <div
                aria-invalid={Boolean(errors.dueAt)}
                className={`rounded-lg border ${errors.dueAt ? `${requiredFieldClassName(true)} [&_input]:!border-transparent` : "border-transparent"}`}
              >
                <DashboardDateInput value={dueAt} readOnly={false} onChange={setDueAt} />
              </div>
            </Field>
            <Field label="Data de referência *">
              <div
                aria-invalid={Boolean(errors.referenceDate)}
                className={`rounded-lg border ${errors.referenceDate ? `${requiredFieldClassName(true)} [&_input]:!border-transparent` : "border-transparent"}`}
              >
                <DashboardDateInput
                  value={referenceDate}
                  readOnly={false}
                  onChange={setReferenceDate}
                />
              </div>
            </Field>
            <div className="col-span-2 sm:col-span-2">
              <Field label="Referência *">
                <Input
                  value={reference}
                  onChange={(event) => setReference(event.target.value)}
                  placeholder="Ex.: 10/2026, SET/2026..."
                  className={requiredFieldClassName(Boolean(errors.reference))}
                  aria-invalid={Boolean(errors.reference)}
                />
              </Field>
            </div>
          </div>
        </section>
        <section className="space-y-3 border-b border-border pb-3">
          <h3>Valores</h3>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-2 xl:grid-cols-6">
            <Field label="Valor original (R$) *">
              <CurrencyInput value={amount} onChange={setAmount} invalid={Boolean(errors.amount)} />
            </Field>
            <Field label="Tem cupom de desconto? *">
              <Select
                value={hasCoupon ? "yes" : "no"}
                onChange={(event) => {
                  const enabled = event.target.value === "yes";
                  setHasCoupon(enabled);
                  if (!enabled) setDiscount("0,00");
                }}
              >
                <option value="no">Não</option>
                <option value="yes">Sim</option>
              </Select>
            </Field>
            <Field label="Desconto (R$)">
              <CurrencyInput value={discount} onChange={setDiscount} disabled={!hasCoupon} />
            </Field>
            <Field label="Valor líquido (R$)">
              <Input disabled value={formatPlatformCurrency(totalCents)} />
            </Field>
            <Field label="Valor pago (R$)">
              <CurrencyInput value={paid} onChange={setPaid} />
            </Field>
            <Field label="Liberado">
              <Toggle checked={released} onChange={setReleased} label={released ? "Sim" : "Não"} />
            </Field>
          </div>
        </section>

        <section>
          <Field label="Observações">
            <Textarea
              rows={4}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Informações adicionais sobre a fatura..."
            />
          </Field>
        </section>
      </div>
    </Modal>
  );
}

export function InvoiceView({
  invoice,
  onClose,
}: {
  invoice: PlatformInvoice | null;
  onClose: () => void;
}) {
  const [auditDetail, setAuditDetail] = React.useState<PlatformInvoice | null>(null);
  const invoiceId = invoice?.id;
  React.useEffect(() => {
    let active = true;
    setAuditDetail(null);
    if (invoiceId)
      void platformApi
        .invoice(invoiceId)
        .then((detail) => {
          if (active) setAuditDetail(detail);
        })
        .catch(() => {
          /* Keep supplied data; never infer audit authors. */
        });
    return () => {
      active = false;
    };
  }, [invoiceId]);
  return (
    <FinancialDetailView
      onClose={onClose}
      value={
        invoice
          ? {
              number: invoice.number,
              audit:
                auditDetail?.id === invoice.id && auditDetail.audit
                  ? auditDetail.audit
                  : { createdAt: invoice.createdAt, updatedAt: invoice.updatedAt },
              customer: invoiceClientName(invoice),
              nature: "RECEIPT",
              category: "Mensalidade",
              currency: invoice.currency,
              issuedAt: invoice.createdAt,
              dueAt: invoice.dueAt,
              competence: invoice.referenceDate?.slice(0, 7),
              status: invoice.status,
              subtotal: invoice.subtotalCents,
              discount: invoice.discountCents,
              total: invoice.totalCents,
              paid: invoice.paidCents,
              coupon: invoice.couponCode,
              notes: invoice.notes,
              subscription: invoice.subscription?.plan?.name ?? invoice.subscription?.id,
              history:
                auditDetail?.id === invoice.id && auditDetail.history
                  ? auditDetail.history.map((event) => ({
                      id: event.id,
                      label:
                        (
                          {
                            CREATED: "Criação",
                            UPDATED: "Alteração",
                            STATUS_CHANGED: "Status alterado",
                            ATTACHMENT_ADDED: "Anexo incluído",
                          } as Record<string, string>
                        )[event.action] ?? event.action,
                      at: event.createdAt,
                      actor: event.actorName ?? undefined,
                    }))
                  : [
                      ...(invoice.paidAt
                        ? [{ id: "paid", label: "Paga", at: invoice.paidAt }]
                        : []),
                      ...(invoice.releasedAt
                        ? [{ id: "released", label: "Liberada", at: invoice.releasedAt }]
                        : []),
                      { id: "created", label: "Criada", at: invoice.createdAt },
                    ].sort((a, b) => b.at.localeCompare(a.at)),
            }
          : null
      }
    />
  );
}

function ReadOnly({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border bg-surface-1 px-3 py-2">
      <div className="text-[11px] uppercase tracking-widest text-muted-foreground">{label}</div>
      <div className="mt-1 text-sm font-medium">{value}</div>
    </div>
  );
}

function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex min-h-10 w-full items-center gap-3 rounded-lg border border-border bg-surface-1 px-3 text-sm"
    >
      <span
        data-toggle-track
        className={`relative h-6 w-11 rounded-full transition ${checked ? "bg-primary" : "bg-muted"}`}
      >
        <span
          className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${checked ? "left-[22px]" : "left-0.5"}`}
        />
      </span>
      {label}
    </button>
  );
}

function CurrencyInput({
  value,
  onChange,
  disabled = false,
  invalid = false,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  invalid?: boolean;
}) {
  return (
    <div
      aria-invalid={invalid}
      className={`flex min-h-10 overflow-hidden rounded-lg border border-border bg-surface-1 focus-within:border-primary ${requiredFieldClassName(invalid)}`}
    >
      <span className="flex items-center border-r border-border px-3 text-sm text-muted-foreground">
        R$
      </span>
      <input
        disabled={disabled}
        inputMode="decimal"
        value={value}
        onChange={(event) => onChange(maskPlatformMoney(event.target.value))}
        onBlur={() => onChange(formatPlatformMoneyInput(parsePlatformMoneyToCents(value)))}
        className="min-w-0 flex-1 bg-transparent px-3 py-2 text-sm outline-none disabled:cursor-not-allowed disabled:opacity-50"
      />
    </div>
  );
}

function InvoiceActions({
  placement = "table",
  row,
  onView,
  onEdit,
  onRemove,
}: {
  placement?: "card" | "table";
  row: PlatformInvoice;
  onView: () => void;
  onEdit: () => void;
  onRemove: () => void;
}) {
  return (
    <div
      data-record-actions
      className={
        placement === "card"
          ? "mt-3 flex justify-end gap-1.5"
          : "mt-3 flex min-w-max justify-end gap-1.5 md:mt-0 md:justify-center"
      }
    >
      <RecordActionGroup>
        <InvoiceAction label="Visualizar" onClick={onView}>
          <Eye className="h-4 w-4" />
        </InvoiceAction>
        <CentralAction permission="platform.subscriptions.update">
          <InvoiceAction label="Editar" onClick={onEdit}>
            <Pencil className="h-4 w-4" />
          </InvoiceAction>
        </CentralAction>
        <CentralAction permission="platform.subscriptions.update">
          <InvoiceAction label="Excluir" disabled={row.status === "VOID"} onClick={onRemove}>
            <Trash2 className="h-4 w-4" />
          </InvoiceAction>
        </CentralAction>
      </RecordActionGroup>
    </div>
  );
}

function MobileInvoiceDetail({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 truncate font-medium">{value}</dd>
    </div>
  );
}

function InvoiceAction({
  label,
  children,
  ...props
}: { label: string; children: React.ReactNode } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const actionClass = label.includes("Excluir")
    ? "action-hover-destructive"
    : label.includes("Editar")
      ? "action-hover-warning"
      : "action-hover-primary";

  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-1 text-muted-foreground transition disabled:cursor-not-allowed disabled:opacity-35 ${actionClass}`}
      {...props}
    >
      {children}
    </button>
  );
}

function Metric({
  label,
  rows,
  icon: Icon,
  tone,
}: {
  label: string;
  rows: PlatformInvoice[];
  icon: React.ComponentType<{ className?: string }>;
  tone: "primary" | "info" | "success" | "warning" | "destructive";
}) {
  const total = rows.reduce((sum, item) => sum + item.totalCents, 0);
  const tones = {
    primary: "bg-primary/10 text-primary",
    info: "bg-info/15 text-info",
    success: "bg-success/15 text-success",
    warning: "bg-warning/15 text-warning",
    destructive: "bg-destructive/10 text-destructive",
  } as const;
  return (
    <IndicatorCard
      label={label}
      value={rows.length}
      subtitle={formatPlatformCurrency(total)}
      icon={<Icon />}
      iconClassName={tones[tone]}
    />
  );
}

function InvoiceStatus({ status }: { status: string }) {
  const labels: Record<string, string> = {
    DRAFT: "Rascunho",
    OPEN: "Em aberto",
    PAID: "Paga",
    OVERDUE: "Vencida",
    VOID: "Cancelada",
    RELEASED: "Liberada",
  };
  const tone =
    status === "PAID" || status === "RELEASED"
      ? "success"
      : status === "OVERDUE"
        ? "warning"
        : status === "VOID"
          ? "default"
          : "info";
  return <Badge tone={tone}>{labels[status] ?? status}</Badge>;
}

function invoiceStatusLabel(status: string) {
  return (
    (
      {
        DRAFT: "Rascunho",
        OPEN: "Em aberto",
        PAID: "Paga",
        OVERDUE: "Vencida",
        VOID: "Cancelada",
        RELEASED: "Liberada",
      } as Record<string, string>
    )[status] ?? status
  );
}

function formatInvoiceDueDate(value: string) {
  const isoDate = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoDate) return `${isoDate[3]}/${isoDate[2]}/${isoDate[1]}`;

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";

  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

function invoiceClientName(invoice: PlatformInvoice) {
  const value = invoice as unknown as {
    tenant?: { name: string } | null;
    subscription?: { client?: { name: string } | null } | null;
  };
  return value.subscription?.client?.name ?? value.tenant?.name ?? "Cliente não informado";
}

function invoiceClientLocation(invoice: PlatformInvoice) {
  const value = invoice as unknown as {
    tenant?: { slug?: string; platformClient?: { city?: string; state?: string } | null } | null;
    subscription?: { client?: { city?: string; state?: string } | null } | null;
  };
  const client = value.subscription?.client ?? value.tenant?.platformClient;
  return [client?.city, client?.state].filter(Boolean).join(" - ") || value.tenant?.slug || "";
}

function matchesInvoiceOption(name: string, query: string) {
  const normalize = (value: string) =>
    value
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLocaleLowerCase("pt-BR");
  return searchTextMatches(normalize(name), normalize(query.trim()));
}
