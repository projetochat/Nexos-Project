import { matchesSearch as searchTextMatches } from "@/lib/search-text";
import { RecordActionGroup } from "@/components/trixus-library/record-action-group";
import {
  LISTING_PERIOD_OPTIONS,
  datesForListingPeriod,
  withinListingDates,
  type ListingPeriod,
} from "@/lib/listing-period";
import { settingsRestoredMessage } from "@/lib/settings-restored-message";
import { ColumnSortButton } from "@/components/trixus-library/column-sort";
import { displayDateTime } from "@/lib/format";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { financialTableTotals, interestAndFine, signedFinancialValue } from "./table-totals";
import { financialFilterKey, readFinancialFilters, writeFinancialFilters } from "./filter-memory";
import { PixIcon } from "@/components/pix-icon";
import { FinancialDetailView } from "./detail-view";
import { useSession } from "@/lib/session";
import * as React from "react";
import { toast } from "sonner";
import {
  Plus,
  SlidersHorizontal,
  Eye,
  Copy,
  Pencil,
  Trash2,
  Receipt,
  DollarSign,
  Clock3,
  CheckCircle2,
  AlertTriangle,
  Ban,
  ArrowUp,
  ArrowDown,
  CalendarDays,
  Paperclip,
  Search,
  Building2,
  Home,
  Monitor,
  Phone,
  Megaphone,
  FileText,
  Percent,
  Circle,
  Users,
  CreditCard,
  Banknote,
  Landmark,
  Barcode,
  Briefcase,
  Truck,
  Headphones,
  Save,
  Upload,
  X,
} from "lucide-react";
import { AdminContainer } from "@/components/admin-shell";
import { CentralAction } from "@/components/central-action";
import { SearchableSelect } from "@/components/searchable-select";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  Select,
  SearchInput,
  Textarea,
  Modal,
  ConfirmDialog,
  SectionHeader,
  FilterGrid,
  ClearFiltersButton,
  IndicatorCard,
  InstanceFilterSelect,
  RecordCard,
  SectionStack,
  RecordAction,
  RecordActionsHeader,
  CompactFinancialTable,
  DataTableHead,
  DataTableFoot,
  DataTableRow,
  DataTableHeaderCell,
  DataTableBody,
  DataTableCell,
  GridPaginationFooter,
  PresentationToggleButton,
  ExportExcelButton,
  RefreshButton,
  RefreshContent,
  useManualRefresh,
  DateInput,
} from "@/components/trixus-library";
import { LayoutGrid, List } from "lucide-react";
import { useIsMobile } from "@/hooks/use-mobile";
import { DASHBOARD_PERIOD_OPTIONS, datesForOperationalPeriod } from "@/lib/operational-filters";
import {
  parsePlatformMoneyToCents,
  formatPlatformMoneyInput,
  maskPlatformMoney,
} from "@/lib/platform-field-formats";
import {
  platformApi,
  type PlatformInvoice,
  type PlatformSubscription,
  type OperationalPeriod,
} from "@/lib/trixus-api";
import {
  financialLedgerApi as api,
  ledgerEntryRow,
  ledgerInvoiceRow,
  type FinancialEntry,
  type FinancialCatalog,
  type FinancialCustomer,
  type LedgerRow,
} from "@/lib/financial-ledger";
import { InvoiceView } from "@/routes/admin.financeiro";
import { showRequiredFieldsToast } from "@/lib/required-fields";
function money(cents: number, currency = "BRL") {
  return ((cents === 0 ? 0 : cents) / 100).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}
const labels: Record<string, string> = {
  OPEN: "Pendente",
  PAID: "Paga",
  VOID: "Cancelada",
  OVERDUE: "Vencida",
  RELEASED: "Liberada",
  DRAFT: "Em cadastro",
};
function Status({ value }: { value: string }) {
  const color =
    value === "PAID"
      ? "#10b981"
      : value === "RELEASED"
        ? "#3b82f6"
        : value === "VOID"
          ? "#f43f5e"
          : "#f59e0b";
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap text-foreground">
      <span
        aria-hidden="true"
        className="h-2 w-2 shrink-0 rounded-full"
        style={{ backgroundColor: color }}
      />
      {labels[value] ?? value}
    </span>
  );
}
export function FinancialWorkspace() {
  const user = useSession((state) => state.user);
  const filterKey = financialFilterKey(user?.id, user?.empresaId);
  return <FinancialWorkspaceContent key={filterKey ?? "no-user"} filterKey={filterKey} />;
}
const financialColumns = [
  "Nº Doc",
  "Cliente",
  "Tipo",
  "Natureza",
  "Forma de pagamento",
  "Emissão",
  "Vencimento",
  "Valor bruto",
  "Desconto",
  "Juro/Multa",
  "Valor líquido",
  "Valor Baixa",
  "Status",
];
const financialColumnSortKeys = [
  "number",
  "name",
  "nature",
  "category",
  "payment",
  "issuedAt",
  "dueAt",
  "subtotalCents",
  "discountCents",
  "charges",
  "totalCents",
  "paidCents",
  "status",
];
function FinancialWorkspaceContent({ filterKey }: { filterKey: string | null }) {
  const [sort, setSort] = React.useState({ field: "default", direction: "asc" });
  const [gridConfigurationOpen, setGridConfigurationOpen] = React.useState(false);
  const [columnQuery, setColumnQuery] = React.useState("");
  const [hiddenColumns, setHiddenColumns] = React.useState<number[]>([3, 4, 8, 9]);
  const columnVisible = (index: number) => !hiddenColumns.includes(index);
  const permissions = useSession((state) => state.user?.permissions);
  const canReadLedger = !!permissions?.includes("platform.finance.read");
  const canReadInvoices = !!permissions?.includes("platform.subscriptions.read");
  const refresh = useManualRefresh(),
    mobile = useIsMobile();
  const [rows, setRows] = React.useState<LedgerRow[]>([]),
    [catalogs, setCatalogs] = React.useState<FinancialCatalog[]>([]),
    [customers, setCustomers] = React.useState<FinancialCustomer[]>([]),
    [subscriptions, setSubscriptions] = React.useState<PlatformSubscription[]>([]);
  const [error, setError] = React.useState(""),
    [loading, setLoading] = React.useState(true),
    [view, setView] = React.useState<"list" | "cards">("list");
  const [selectedRows, setSelectedRows] = React.useState<Set<string>>(() => new Set());
  const selectionKey = (row: LedgerRow) => `${row.source}:${row.id}`;
  const toggleSelection = (row: LedgerRow, checked: boolean) => {
    setSelectedRows((previous) => {
      const next = new Set(previous);
      if (checked) next.add(selectionKey(row));
      else next.delete(selectionKey(row));
      return next;
    });
  };
  const [remembered] = React.useState(() => readFinancialFilters(filterKey));
  const [currency, setCurrency] = React.useState(remembered.currency);
  const [q, setQ] = React.useState(remembered.q),
    [nature, setNature] = React.useState(remembered.nature),
    [status, setStatus] = React.useState(remembered.status),
    [category, setCategory] = React.useState(remembered.category),
    [payment, setPayment] = React.useState(remembered.payment),
    [basis, setBasis] = React.useState(remembered.basis),
    [period, setPeriod] = React.useState<ListingPeriod>(remembered.period),
    [dates, setDates] = React.useState(remembered.dates);
  React.useEffect(() => {
    writeFinancialFilters(filterKey, {
      currency,
      q,
      nature,
      status,
      category,
      payment,
      basis,
      period,
      dates,
    });
  }, [filterKey, currency, q, nature, status, category, payment, basis, period, dates]);
  const [page, setPage] = React.useState(1),
    [pageSize, setPageSize] = React.useState(25),
    [form, setForm] = React.useState<{ entry?: FinancialEntry; copy?: boolean } | null>(null),
    [invoiceEdit, setInvoiceEdit] = React.useState<PlatformInvoice | null>(null),
    [invoiceView, setInvoiceView] = React.useState<PlatformInvoice | null>(null),
    [detail, setDetail] = React.useState<FinancialEntry | null>(null),
    [remove, setRemove] = React.useState<LedgerRow | null>(null);
  const load = React.useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [entries, cat, cust, subs, invoices] = await Promise.all([
        canReadLedger ? loadAllEntries() : Promise.resolve([]),
        canReadLedger ? api.catalogs() : Promise.resolve([]),
        canReadLedger ? api.customers() : Promise.resolve([]),
        canReadInvoices
          ? platformApi.subscriptions({ pageSize: 100 })
          : Promise.resolve({ items: [] }),
        canReadInvoices ? loadAllInvoices() : Promise.resolve([]),
      ]);
      setRows([...entries.map(ledgerEntryRow), ...invoices.map(ledgerInvoiceRow)]);
      setCatalogs(cat);
      setCustomers(cust);
      setSubscriptions(subs.items);
    } catch (e) {
      setError((e as Error).message);
      throw e;
    } finally {
      setLoading(false);
    }
  }, [canReadLedger, canReadInvoices]);
  React.useEffect(() => {
    void load().catch(() => {});
  }, [load]);
  React.useEffect(() => setPage(1), [q, nature, status, category, payment, basis, dates, currency]);
  const filtered = rows.filter(
    (r) =>
      r.currency === currency &&
      (!q ||
        searchTextMatches(`${r.name} ${r.number}`.toLocaleLowerCase(), q.toLocaleLowerCase())) &&
      (!nature || r.nature === nature) &&
      (!status || r.status === status) &&
      (!category || r.category === category) &&
      (!payment || r.payment === payment) &&
      withinListingDates(basis === "issued" ? r.issuedAt : r.dueAt, dates),
  );
  const ordered = React.useMemo(() => {
    if (sort.field === "default") return filtered;
    const value = (r: LedgerRow): string | number => {
      switch (sort.field) {
        case "number":
          return r.number;
        case "name":
          return r.name;
        case "issuedAt":
          return r.issuedAt;
        case "dueAt":
          return r.dueAt;
        case "nature":
          return r.nature === "EXPENSE" ? "Despesa" : "Receita";
        case "category":
          return r.category;
        case "payment":
          return r.payment;
        case "subtotalCents":
          return signedFinancialValue(r, r.subtotalCents);
        case "discountCents":
          return signedFinancialValue(r, r.discountCents);
        case "charges":
          return signedFinancialValue(r, interestAndFine(r));
        case "paidCents":
          return signedFinancialValue(r, r.paidCents ?? 0);
        case "totalCents":
          return signedFinancialValue(r, r.totalCents);
        default:
          return labels[r.status] ?? r.status;
      }
    };
    return [...filtered].sort((a, b) => {
      const av = value(a),
        bv = value(b);
      const result =
        typeof av === "number" && typeof bv === "number"
          ? av - bv
          : String(av).localeCompare(String(bv), "pt-BR", { numeric: true });
      return sort.direction === "desc" ? -result : result;
    });
  }, [filtered, sort]);
  React.useEffect(() => setPage(1), [sort]);
  const totals = financialTableTotals(filtered);
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize)),
    paged = ordered.slice((Math.min(page, pages) - 1) * pageSize, Math.min(page, pages) * pageSize);
  const active = !!(
    currency !== "BRL" ||
    q ||
    nature ||
    status ||
    category ||
    payment ||
    basis !== "issued" ||
    period !== "today"
  );
  function reset() {
    setCurrency("BRL");
    setQ("");
    setNature("");
    setStatus("");
    setCategory("");
    setPayment("");
    setBasis("issued");
    setPeriod("today");
    setDates(datesForOperationalPeriod("today"));
  }
  function actions(row: LedgerRow) {
    return (
      <div className="flex justify-end gap-2">
        <RecordActionGroup>
          <RecordAction
            icon={<Eye />}
            label="Visualizar"
            success
            onClick={() => {
              if (row.invoice) setInvoiceView(row.invoice);
              else
                void api
                  .detail(row.id)
                  .then(setDetail)
                  .catch((e) => toast.error(e.message));
            }}
          />
          <CentralAction permission="platform.finance.update">
            <RecordAction
              icon={<Copy />}
              label="Duplicar"
              disabled={row.currency !== "BRL"}
              onClick={() => setForm({ entry: row.entry ?? invoiceDraft(row), copy: true })}
            />
          </CentralAction>
          <CentralAction
            permission={row.invoice ? "platform.subscriptions.update" : "platform.finance.update"}
          >
            <RecordAction
              icon={<Pencil />}
              label="Editar"
              disabled={row.status === "VOID"}
              onClick={() =>
                row.invoice ? setInvoiceEdit(row.invoice) : setForm({ entry: row.entry })
              }
            />
            <RecordAction
              icon={<Trash2 />}
              label="Excluir"
              danger
              disabled={
                ["PAID", "VOID", "RELEASED"].includes(row.status) ||
                (row.paidCents ?? 0) > 0 ||
                Boolean(row.invoice?.released || row.invoice?.releasedAt || row.invoice?.paidAt)
              }
              onClick={() => setRemove(row)}
            />
          </CentralAction>
        </RecordActionGroup>
      </div>
    );
  }
  const footer = (
    <GridPaginationFooter
      placement={mobile || view === "cards" ? "cards" : "integrated"}
      visible={paged.length}
      total={filtered.length}
      page={Math.min(page, pages)}
      pageSize={pageSize}
      totalPages={pages}
      onPageSize={(n) => {
        setPageSize(n);
        setPage(1);
      }}
      onPage={setPage}
    />
  );
  return (
    <AdminContainer>
      <SectionHeader
        title="Financeiro"
        subtitle={`${filtered.length} ${filtered.length === 1 ? "registro" : "registros"}.`}
        actions={
          <>
            <RefreshButton refresh={refresh} fetching={loading} onRefresh={load} />
            <CentralAction permission="platform.finance.update">
              <Button size="sm" onClick={() => setForm({})}>
                <Plus size={14} /> Nova Fatura
              </Button>
            </CentralAction>
          </>
        }
      />
      <SectionStack>
        <Card className="p-3">
          <FilterGrid desktopColumns={9} data-financial-filters>
            <div className="lg:col-span-2">
              <Field label="Busca">
                <SearchInput
                  value={q}
                  onChange={setQ}
                  placeholder="Buscar por cliente, número da fatura ou outro dado..."
                />
              </Field>
            </div>
            <Field label="Tipo">
              <Select value={nature} onChange={(e) => setNature(e.target.value)}>
                <option value="">Todos</option>
                <option value="RECEIPT">Receita</option>
                <option value="EXPENSE">Despesa</option>
              </Select>
            </Field>
            <Field label="Situação">
              <Select value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="">Todas</option>
                {Object.entries(labels)
                  .filter(([v]) => ["OPEN", "PAID", "RELEASED"].includes(v))
                  .map(([v, t]) => (
                    <option key={v} value={v}>
                      {t}
                    </option>
                  ))}
              </Select>
            </Field>
            <Field label="Natureza">
              <Select value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="">Todas</option>
                {[
                  ...new Set([
                    ...catalogChoices(
                      "CATEGORY",
                      catalogs.filter((c) => c.kind === "CATEGORY"),
                      nature,
                    ).map((c) => c.name),
                    ...rows.map((r) => r.category),
                  ]),
                ].map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </Select>
            </Field>
            <Field label="Forma de pagamento">
              <Select value={payment} onChange={(e) => setPayment(e.target.value)}>
                <option value="">Todas</option>
                {[
                  ...new Set([
                    ...catalogChoices(
                      "PAYMENT_METHOD",
                      catalogs.filter((c) => c.kind === "PAYMENT_METHOD"),
                      nature,
                    ).map((c) => c.name),
                    ...rows.map((r) => r.payment),
                  ]),
                ].map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </Select>
            </Field>
            <Field label="Data do período">
              <Select value={basis} onChange={(e) => setBasis(e.target.value)}>
                <option value="issued">Emissão</option>
                <option value="due">Vencimento</option>
              </Select>
            </Field>
            <Field label="Período">
              <Select
                value={period}
                onChange={(e) => {
                  const p = e.target.value as ListingPeriod;
                  setPeriod(p);
                  if (p !== "custom") setDates(datesForListingPeriod(p));
                }}
              >
                {LISTING_PERIOD_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Dt. Inicial">
              <DateInput
                value={dates.start}
                onChange={(v) => setDates((d) => ({ ...d, start: v }))}
                readOnly={period !== "custom"}
              />
            </Field>
            <Field label="Dt. Final">
              <DateInput
                value={dates.end}
                onChange={(v) => setDates((d) => ({ ...d, end: v }))}
                readOnly={period !== "custom"}
              />
            </Field>
            {active && <ClearFiltersButton onClick={reset} />}
          </FilterGrid>
        </Card>
        <RefreshContent refreshing={refresh.refreshing || loading}>
          <SectionStack>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-5">
              {[
                ["Total faturas", "", DollarSign, "bg-violet-100 text-violet-600"],
                ["Em aberto", "OPEN", Clock3, "bg-sky-100 text-sky-600"],
                ["Pagas", "PAID", CheckCircle2, "bg-emerald-100 text-emerald-600"],
                ["Vencidas", "OVERDUE", AlertTriangle, "bg-amber-100 text-amber-600"],
                ["Canceladas", "VOID", Ban, "bg-rose-100 text-rose-600"],
              ].map(([title, s, Icon, color]) => {
                const list = filtered.filter(
                  (r) =>
                    !s ||
                    (s === "OVERDUE"
                      ? r.status === "OPEN" &&
                        r.dueAt.slice(0, 10) < new Date().toISOString().slice(0, 10)
                      : r.status === s),
                );
                const I = Icon as typeof Receipt;
                return (
                  <IndicatorCard
                    key={String(title)}
                    className="financial-summary-indicator"
                    label={`${title} (${list.length})`}
                    valueClassName="!font-sans !text-[15.125px] sm:!text-xl !leading-[20px] sm:!leading-6 !whitespace-nowrap"
                    value={money(
                      list.reduce(
                        (n, r) => n + (r.nature === "EXPENSE" ? -r.totalCents : r.totalCents),
                        0,
                      ),
                      currency,
                    )}
                    icon={<I />}
                    iconClassName={String(color)}
                  />
                );
              })}
            </div>
            <div data-listing-toolbar className="flex justify-end gap-1.5">
              {!mobile && (
                <Popover open={gridConfigurationOpen} onOpenChange={setGridConfigurationOpen}>
                  <PopoverTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      data-record-control="true"
                      data-icon-only="true"
                      aria-label="Configuração de grade"
                      title="Configuração de grade"
                    >
                      <SlidersHorizontal className="h-4 w-4" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent align="end" className="w-80 p-0 normal-case tracking-normal">
                    <div className="border-b border-border p-3">
                      <p className="mb-2 text-sm font-semibold">Configuração de grade</p>
                      <SearchInput
                        value={columnQuery}
                        onChange={setColumnQuery}
                        placeholder="Buscar campo..."
                      />
                    </div>
                    <div className="max-h-[min(22.25rem,60vh)] overflow-y-auto p-3">
                      <p className="mb-2 text-xs font-semibold">Campos Nativos</p>
                      {financialColumns
                        .map((label, index) => ({ label, index }))
                        .filter(({ label }) =>
                          searchTextMatches(
                            label
                              .normalize("NFD")
                              .replace(/[\u0300-\u036f]/g, "")
                              .toLocaleLowerCase(),
                            columnQuery
                              .normalize("NFD")
                              .replace(/[\u0300-\u036f]/g, "")
                              .toLocaleLowerCase(),
                          ),
                        )
                        .map(({ label, index }) => (
                          <label
                            key={label}
                            className="flex min-h-8 items-center justify-between gap-3 text-xs"
                          >
                            <span>{label}</span>
                            <Switch
                              aria-label={label}
                              checked={columnVisible(index)}
                              onCheckedChange={(checked) =>
                                setHiddenColumns((v) =>
                                  checked ? v.filter((i) => i !== index) : [...v, index],
                                )
                              }
                            />
                          </label>
                        ))}
                    </div>
                    <div className="grid grid-cols-3 gap-1 border-t border-border p-2">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setHiddenColumns([3, 4, 8, 9]);
                          setColumnQuery("");
                          setGridConfigurationOpen(false);
                          toast.success(settingsRestoredMessage("Grade do Financeiro"));
                        }}
                      >
                        Restaurar grade
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setHiddenColumns(financialColumns.map((_, i) => i))}
                      >
                        Ocultar todas
                      </Button>
                      <Button variant="secondary" size="sm" onClick={() => setHiddenColumns([])}>
                        Mostrar todas
                      </Button>
                    </div>
                  </PopoverContent>
                </Popover>
              )}
              <ExportExcelButton
                rows={paged.map((r) => [
                  r.number,
                  r.name,
                  r.nature === "EXPENSE" ? "Despesa" : "Receita",
                  r.category,
                  r.payment,
                  r.issuedAt.slice(0, 10).split("-").reverse().join("/"),
                  r.dueAt.slice(0, 10).split("-").reverse().join("/"),
                  signedFinancialValue(r, r.subtotalCents) / 100,
                  signedFinancialValue(r, r.discountCents) / 100,
                  signedFinancialValue(r, interestAndFine(r)) / 100,
                  signedFinancialValue(r, r.totalCents) / 100,
                  signedFinancialValue(r, r.paidCents ?? 0) / 100,
                  labels[r.status] ?? r.status,
                ])}
                headers={[
                  "Nº Doc",
                  "Cliente",
                  "Tipo",
                  "Natureza",
                  "Forma de pagamento",
                  "Emissão",
                  "Vencimento",
                  "Valor bruto",
                  "Desconto",
                  "Juro/Multa",
                  "Valor líquido",
                  "Valor Baixa",
                  "Status",
                ]}
                fileName="financeiro"
              />
              {!mobile && (
                <>
                  <PresentationToggleButton
                    mode="cards"
                    variant={view === "cards" ? "primary" : "secondary"}
                    onClick={() => setView("cards")}
                    aria-label="Cards"
                  />
                  <PresentationToggleButton
                    mode="list"
                    variant={view === "list" ? "primary" : "secondary"}
                    onClick={() => setView("list")}
                    aria-label="Lista"
                  />
                </>
              )}
            </div>
            {error ? (
              <Card className="p-3">
                {error}
                <Button onClick={() => void load().catch(() => {})}>Tentar novamente</Button>
              </Card>
            ) : !filtered.length ? (
              <EmptyState
                icon={<Receipt className="h-5 w-5" />}
                title="Nenhuma fatura encontrada"
                description="Ajuste os filtros para consultar as faturas."
              />
            ) : mobile || view === "cards" ? (
              <div>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {paged.map((r) => (
                    <RecordCard key={r.source + r.id}>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h3 className="truncate !text-base !leading-6 font-semibold">{r.name}</h3>
                          <p className="text-xs text-muted-foreground">Nro. Doc: {r.number}</p>
                        </div>
                        <Status value={r.status} />
                      </div>
                      <div className="my-3 grid grid-cols-3 gap-3 text-sm">
                        <span className="flex gap-2">
                          {r.nature === "EXPENSE" ? (
                            <ArrowDown size={16} className="text-red-500" />
                          ) : (
                            <ArrowUp size={16} className="text-emerald-500" />
                          )}
                          {r.nature === "EXPENSE" ? "Despesa" : "Receita"}
                        </span>
                        <span className="flex min-w-0 items-center gap-2">
                          <CatalogIcon kind="CATEGORY" name={r.category} />
                          <span className="min-w-0 break-words">{r.category}</span>
                        </span>
                        <span className="flex min-w-0 items-center gap-2">
                          <CatalogIcon kind="PAYMENT_METHOD" name={r.payment} />
                          <span className="min-w-0 break-words">{r.payment}</span>
                        </span>
                      </div>
                      <div className="mb-3 grid grid-cols-4 gap-2 border-y border-border py-3 text-xs">
                        <span>
                          Dt. Emissão
                          <br />
                          {r.issuedAt.slice(0, 10).split("-").reverse().join("/")}
                        </span>
                        <span>
                          Dt. Vencimento
                          <br />
                          {r.dueAt.slice(0, 10).split("-").reverse().join("/")}
                        </span>
                        <span>
                          Vlr Original
                          <br />
                          {money(r.subtotalCents, r.currency)}
                        </span>
                        <span>
                          <span className="sm:hidden">Vlr. Líquido</span>
                          <span className="hidden sm:inline">Valor líquido</span>
                          <br />
                          <strong>{money(r.totalCents, r.currency)}</strong>
                        </span>
                      </div>
                      {actions(r)}
                    </RecordCard>
                  ))}
                </div>
                {footer}
              </div>
            ) : (
              <Card
                padding={false}
                className="financial-compact-surface min-w-0 w-full max-w-full overflow-hidden !rounded-[8px]"
              >
                <div
                  className="financial-table-scroll min-w-0 w-full max-w-full overflow-x-auto"
                  role="region"
                  aria-label="Tabela do Financeiro com rolagem horizontal"
                  tabIndex={0}
                >
                  <CompactFinancialTable className="w-full min-w-[1120px]">
                    <DataTableHead>
                      <DataTableRow>
                        <DataTableHeaderCell className="w-9 text-center">
                          <input
                            type="checkbox"
                            className="h-[13.6px] w-[13.6px] align-middle"
                            aria-label="Selecionar registros desta página"
                            checked={
                              paged.length > 0 &&
                              paged.every((r) => selectedRows.has(selectionKey(r)))
                            }
                            ref={(input) => {
                              if (input)
                                input.indeterminate =
                                  paged.some((r) => selectedRows.has(selectionKey(r))) &&
                                  !paged.every((r) => selectedRows.has(selectionKey(r)));
                            }}
                            onChange={(event) => {
                              const checked = event.target.checked;
                              setSelectedRows((previous) => {
                                const next = new Set(previous);
                                paged.forEach((r) =>
                                  checked
                                    ? next.add(selectionKey(r))
                                    : next.delete(selectionKey(r)),
                                );
                                return next;
                              });
                            }}
                          />
                        </DataTableHeaderCell>
                        {[
                          "Nº Doc",
                          "Cliente",
                          "Tipo",
                          "Natureza",
                          "Forma de pagamento",
                          "Emissão",
                          "Vencimento",
                          "Valor bruto",
                          "Desconto",
                          "Juro/Multa",
                          "Valor líquido",
                          "Valor Baixa",
                          "Status",
                        ].map(
                          (t, columnIndex) =>
                            columnVisible(columnIndex) && (
                              <DataTableHeaderCell
                                key={t}
                                data-financial-column={financialColumnSortKeys[columnIndex]}
                                aria-sort={
                                  sort.field === financialColumnSortKeys[columnIndex]
                                    ? sort.direction === "asc"
                                      ? "ascending"
                                      : "descending"
                                    : "none"
                                }
                                className={`px-3 py-3 ${["Valor bruto", "Desconto", "Juro/Multa", "Valor líquido", "Valor Baixa"].includes(t) ? "text-right" : ["Emissão", "Vencimento"].includes(t) ? "text-center" : "text-left"} text-[11px] font-semibold uppercase tracking-wide text-muted-foreground`}
                              >
                                <ColumnSortButton
                                  label={t}
                                  direction={
                                    sort.field === financialColumnSortKeys[columnIndex]
                                      ? (sort.direction as "asc" | "desc")
                                      : undefined
                                  }
                                  onClick={() =>
                                    setSort((previous) => {
                                      const field = financialColumnSortKeys[columnIndex];
                                      if (previous.field !== field)
                                        return { field, direction: "asc" };
                                      return previous.direction === "asc"
                                        ? { field, direction: "desc" }
                                        : { field: "default", direction: "asc" };
                                    })
                                  }
                                />
                              </DataTableHeaderCell>
                            ),
                        )}
                        <RecordActionsHeader className="w-[180px] px-3 py-3 text-[11px] uppercase tracking-wide text-muted-foreground">
                          Ações
                        </RecordActionsHeader>
                      </DataTableRow>
                    </DataTableHead>
                    <DataTableBody>
                      {paged.map((r) => (
                        <DataTableRow key={r.source + r.id}>
                          <DataTableCell className="w-9 text-center">
                            <input
                              type="checkbox"
                              className="h-[13.6px] w-[13.6px] align-middle"
                              aria-label={`Selecionar documento ${r.number} de ${r.name}`}
                              checked={selectedRows.has(selectionKey(r))}
                              onChange={(event) => toggleSelection(r, event.target.checked)}
                            />
                          </DataTableCell>
                          {[
                            r.number,
                            r.name,
                            r.nature === "EXPENSE" ? "Despesa" : "Receita",
                            r.category,
                            r.payment,
                            r.issuedAt.slice(0, 10).split("-").reverse().join("/"),
                            r.dueAt.slice(0, 10).split("-").reverse().join("/"),
                            money(signedFinancialValue(r, r.subtotalCents), r.currency),
                            money(signedFinancialValue(r, r.discountCents), r.currency),
                            money(signedFinancialValue(r, interestAndFine(r)), r.currency),
                            money(signedFinancialValue(r, r.totalCents), r.currency),
                            money(signedFinancialValue(r, r.paidCents), r.currency),
                          ].map(
                            (v, i) =>
                              columnVisible(i) && (
                                <DataTableCell
                                  key={i}
                                  data-financial-column={financialColumnSortKeys[i]}
                                  className={`px-3 py-3 ${i >= 7 && i <= 11 ? "text-right tabular-nums" : i === 5 || i === 6 ? "text-center tabular-nums" : ""} ${i === 10 ? "font-semibold" : ""}`}
                                >
                                  {i === 2 ? (
                                    <span className="flex items-center justify-start gap-2">
                                      {r.nature === "EXPENSE" ? (
                                        <ArrowDown size={16} className="shrink-0 text-red-500" />
                                      ) : (
                                        <ArrowUp size={16} className="shrink-0 text-emerald-500" />
                                      )}
                                      {v}
                                    </span>
                                  ) : i === 3 || i === 4 ? (
                                    <span className="flex items-center gap-2">
                                      <CatalogIcon
                                        kind={i === 3 ? "CATEGORY" : "PAYMENT_METHOD"}
                                        name={String(v)}
                                      />
                                      <span>{v}</span>
                                    </span>
                                  ) : (
                                    v
                                  )}
                                </DataTableCell>
                              ),
                          )}
                          {columnVisible(12) && (
                            <DataTableCell className="text-left">
                              <div className="flex justify-start">
                                <Status value={r.status} />
                              </div>
                            </DataTableCell>
                          )}
                          <DataTableCell className="px-3 py-3">{actions(r)}</DataTableCell>
                        </DataTableRow>
                      ))}
                    </DataTableBody>
                    <DataTableFoot>
                      <DataTableRow>
                        <DataTableCell
                          colSpan={
                            1 +
                            financialColumns.slice(0, 7).filter((_, i) => columnVisible(i)).length
                          }
                        >
                          Total dos registros filtrados
                        </DataTableCell>
                        {[
                          totals.gross,
                          totals.discount,
                          totals.charges,
                          totals.net,
                          totals.settled,
                        ].map(
                          (value, index) =>
                            columnVisible(index + 7) && (
                              <DataTableCell key={index} className="text-right tabular-nums">
                                {money(value, currency)}
                              </DataTableCell>
                            ),
                        )}
                        <DataTableCell colSpan={columnVisible(12) ? 2 : 1} />
                      </DataTableRow>
                    </DataTableFoot>
                  </CompactFinancialTable>
                </div>
                {footer}
              </Card>
            )}
          </SectionStack>
        </RefreshContent>
      </SectionStack>
      {form && (
        <EntryForm
          initial={form.entry}
          copy={form.copy}
          catalogs={catalogs}
          customers={customers}
          onClose={() => setForm(null)}
          onSaved={() => {
            setForm(null);
            void load().catch(() => {});
          }}
          onCatalog={(v) => setCatalogs((c) => [...c.filter((item) => item.id !== v.id), v])}
        />
      )}
      <InvoiceView invoice={invoiceView} onClose={() => setInvoiceView(null)} />
      {invoiceEdit && (
        <EntryForm
          initial={invoiceDraft(ledgerInvoiceRow(invoiceEdit))}
          invoiceId={invoiceEdit.id}
          catalogs={catalogs}
          customers={customers}
          onClose={() => setInvoiceEdit(null)}
          onSaved={() => {
            setInvoiceEdit(null);
            void load().catch(() => {});
          }}
          onCatalog={(v) => setCatalogs((c) => [...c.filter((item) => item.id !== v.id), v])}
        />
      )}
      <EntryDetail value={detail} onClose={() => setDetail(null)} />
      <ConfirmDialog
        open={!!remove}
        onClose={() => setRemove(null)}
        title="Excluir lançamento financeiro?"
        description="O lançamento será excluído ou cancelado conforme sua origem, preservando a auditoria. Financeiros baixados ou liberados não podem ser excluídos."
        confirmLabel="Excluir"
        destructive
        onConfirm={async () => {
          if (!remove) return;
          try {
            if (remove.source === "entry") await api.remove(remove.id);
            else await platformApi.deleteInvoice(remove.id);
            setRemove(null);
            await load();
          } catch (e) {
            toast.error((e as Error).message);
          }
        }}
      />
    </AdminContainer>
  );
}
async function loadAllInvoices() {
  const result: PlatformInvoice[] = [];
  for (let page = 1; page <= 100; page++) {
    const r = await platformApi.invoices({ page, pageSize: 100 });
    result.push(...r.items);
    if (r.items.length < 100) return result;
  }
  throw new Error("A consulta excedeu o limite. Refine o período.");
}
function invoiceDraft(row: LedgerRow): FinancialEntry {
  const invoice = row.invoice;
  const details = (invoice?.financialDetails ?? {}) as Partial<FinancialEntry>;
  return {
    id: "",
    requestId: crypto.randomUUID(),
    number: "",
    documentNumber: row.number,
    nature: "RECEIPT",
    customerId:
      (row.invoice?.client as { rootCustomerLink?: { customerId?: string } } | null)
        ?.rootCustomerLink?.customerId ??
      (row.invoice?.subscription?.client as { rootCustomerLink?: { customerId?: string } } | null)
        ?.rootCustomerLink?.customerId ??
      "",
    customerNameSnapshot: row.name,
    categoryId: "",
    categorySnapshot: "",
    costCenterId: "",
    costCenterSnapshot: "",
    paymentMethodId: "",
    paymentMethodSnapshot: "",
    currency: "BRL",
    dueAt: row.dueAt,
    competence: new Date().toISOString().slice(0, 7),
    recurring: false,
    subtotalCents: row.subtotalCents,
    discountCents: row.discountCents,
    interestCents: 0,
    fineCents: 0,
    totalCents: row.totalCents,
    paidCents: invoice?.paidCents ?? 0,
    revision: 1,
    createdAt: invoice?.createdAt ?? new Date().toISOString(),
    updatedAt: invoice?.updatedAt,
    subscriptionId: invoice?.subscription?.id,
    issuedAt: row.issuedAt,
    notes: invoice?.notes ?? "",
    status: invoice?.status ?? "OPEN",
    ...details,
  };
}

function EntryForm({
  invoiceId,
  initial,
  copy,
  catalogs,
  customers,
  onClose,
  onSaved,
  onCatalog,
}: {
  invoiceId?: string;
  initial?: FinancialEntry;
  copy?: boolean;
  catalogs: FinancialCatalog[];
  customers: FinancialCustomer[];
  onClose: () => void;
  onSaved: () => void;
  onCatalog: (v: FinancialCatalog) => void;
}) {
  const [requestId] = React.useState(() => crypto.randomUUID()),
    [documentNumber, setDocumentNumber] = React.useState(initial?.documentNumber ?? ""),
    [nature, setNature] = React.useState(initial?.nature ?? "RECEIPT"),
    [customerId, setCustomerId] = React.useState(initial?.customerId ?? ""),
    [categoryId, setCategoryId] = React.useState(initial?.categoryId ?? ""),
    [costCenterId, setCostCenterId] = React.useState(initial?.costCenterId ?? ""),
    [paymentMethodId, setPaymentMethodId] = React.useState(initial?.paymentMethodId ?? ""),
    [issuedAt, setIssuedAt] = React.useState(
      initial?.issuedAt.slice(0, 10) ?? new Date().toISOString().slice(0, 10),
    ),
    [dueAt, setDueAt] = React.useState(
      initial?.dueAt.slice(0, 10) ?? new Date().toISOString().slice(0, 10),
    ),
    [competence, setCompetence] = React.useState(
      initial?.competence ?? new Date().toISOString().slice(0, 7),
    ),
    [recurring, setRecurring] = React.useState(initial?.recurring ?? false),
    [status, setStatus] = React.useState(initial?.status ?? "OPEN"),
    [notes, setNotes] = React.useState(`${initial?.notes ?? ""}${copy ? " - cópia" : ""}`),
    [values, setValues] = React.useState({
      subtotalCents: formatPlatformMoneyInput(initial?.subtotalCents ?? 0),
      discountCents: formatPlatformMoneyInput(initial?.discountCents ?? 0),
      interestCents: formatPlatformMoneyInput(initial?.interestCents ?? 0),
      fineCents: formatPlatformMoneyInput(initial?.fineCents ?? 0),
    }),
    [files, setFiles] = React.useState<File[]>([]),
    [saving, setSaving] = React.useState(false),
    [savedId, setSavedId] = React.useState<string | null>(null),
    [catalogForm, setCatalogForm] = React.useState<{
      kind: FinancialCatalog["kind"];
      name: string;
      id?: string;
      nature?: string;
    } | null>(null);
  const [catalogList, setCatalogList] = React.useState<FinancialCatalog["kind"] | null>(null);
  const [catalogQuery, setCatalogQuery] = React.useState("");
  const catalogTitles = {
    CATEGORY: "Categorias / Naturezas",
    COST_CENTER: "Centros de custo",
    PAYMENT_METHOD: "Formas de pagamento",
  };
  const registeredCatalogs = catalogList
    ? catalogChoices(
        catalogList,
        catalogs.filter((c) => c.kind === catalogList),
        nature,
      ).filter((c) =>
        searchTextMatches(c.name.toLocaleLowerCase(), catalogQuery.toLocaleLowerCase()),
      )
    : [];
  const total =
    parsePlatformMoneyToCents(values.subtotalCents) -
    parsePlatformMoneyToCents(values.discountCents) +
    parsePlatformMoneyToCents(values.interestCents) +
    parsePlatformMoneyToCents(values.fineCents);
  const availableCustomers = customers;
  async function save() {
    const missing = [
      !documentNumber.trim() && "Nº Doc",
      !customerId && "Cliente / Fornecedor",
      !categoryId && "Natureza",
      !costCenterId && "Centro de custo",
      !paymentMethodId && "Forma de pagamento",
      !issuedAt && "Data de emissão",
      !dueAt && "Data de vencimento",
      !competence && "Competência",
      parsePlatformMoneyToCents(values.subtotalCents) <= 0 && "Valor original",
    ].filter(Boolean) as string[];
    if (missing.length) {
      showRequiredFieldsToast(missing);
      return;
    }
    if (total < 0) {
      toast.error("O desconto não pode superar o valor original.");
      return;
    }
    setSaving(true);
    let committedId = savedId;
    try {
      const payload = {
        requestId,
        documentNumber: documentNumber.trim(),
        nature,
        customerId,
        categoryId,
        costCenterId,
        paymentMethodId,
        issuedAt,
        dueAt,
        competence,
        recurring,
        status,
        notes,
        revision: initial?.revision,
        subscriptionId: initial?.subscriptionId ?? undefined,
        ...Object.fromEntries(
          Object.entries(values).map(([k, v]) => [k, parsePlatformMoneyToCents(v)]),
        ),
      };
      const row = savedId
        ? { id: savedId }
        : invoiceId
          ? await api.saveInvoice(invoiceId, payload)
          : await api.save(!copy && initial?.id ? initial.id : null, payload);
      committedId = row.id;
      setSavedId(row.id);
      for (const file of [...files]) {
        const base64 = await fileBase64(file);
        await (invoiceId ? api.attachInvoice : api.attach)(row.id, {
          name: file.name,
          mimeType: file.type,
          base64,
        });
        setFiles((prev) => prev.filter((f) => f !== file));
      }
      onSaved();
    } catch (e) {
      toast.error((e as Error).message, {
        description: committedId
          ? "O lançamento foi salvo; tente novamente somente para concluir os anexos pendentes."
          : undefined,
      });
    } finally {
      setSaving(false);
    }
  }
  function addFiles(chosen: File[]) {
    if (files.length + chosen.length > 10 || chosen.some((f) => f.size > 10 * 1024 * 1024)) {
      toast.error("Máximo de 10 anexos, até 10 MB cada.");
      return;
    }
    if (
      chosen.some(
        (f) => !["application/pdf", "image/png", "image/jpeg", "image/webp"].includes(f.type),
      )
    ) {
      toast.error("Selecione arquivos PDF, PNG, JPG ou WebP.");
      return;
    }
    setFiles((f) => [...f, ...chosen]);
  }
  function catalogField(
    label: string,
    kind: FinancialCatalog["kind"],
    value: string,
    change: (id: string) => void,
  ) {
    const options = catalogs.filter(
      (c) => c.kind === kind && (kind !== "CATEGORY" || !c.nature || c.nature === nature),
    );
    return (
      <Field label={`${label} *`}>
        <LocalSearch
          label={label}
          value={value}
          onChange={(id) => {
            if (!id.startsWith("preset:")) {
              change(id);
              return;
            }
            const name = id.slice(7);
            void api
              .catalog({ kind, name, nature: kind === "CATEGORY" ? nature : undefined })
              .then((item) => {
                onCatalog(item);
                change(item.id);
              })
              .catch((e) => toast.error(e.message));
          }}
          options={catalogChoices(kind, options, nature)}
          placeholder="Selecione..."
          leading={
            value ? (
              <CatalogIcon kind={kind} name={options.find((c) => c.id === value)?.name ?? ""} />
            ) : (
              <Search size={16} />
            )
          }
          renderOption={(o) => (
            <span className="flex items-center gap-2">
              <CatalogIcon kind={kind} name={o.name} />
              <span className="flex-1">{o.name}</span>
              {kind === "CATEGORY" &&
                (() => {
                  const categoryNature = o.id.startsWith("preset:")
                    ? nature
                    : options.find((item) => item.id === o.id)?.nature;
                  const label =
                    categoryNature === "EXPENSE"
                      ? "Despesa"
                      : categoryNature === "RECEIPT"
                        ? "Receita"
                        : "Ambos";
                  return (
                    <span
                      role="img"
                      aria-label={label}
                      title={label}
                      className="inline-flex shrink-0 items-center gap-1"
                    >
                      {categoryNature !== "EXPENSE" && (
                        <ArrowUp
                          size={14}
                          className={`text-emerald-500 ${nature === "RECEIPT" ? "order-2" : "order-1"}`}
                          aria-hidden="true"
                        />
                      )}
                      {categoryNature !== "RECEIPT" && (
                        <ArrowDown
                          size={14}
                          className={`text-red-500 ${nature === "RECEIPT" ? "order-1" : "order-2"}`}
                          aria-hidden="true"
                        />
                      )}
                    </span>
                  );
                })()}
            </span>
          )}
          footer={
            <button
              className="flex w-full items-center gap-2 border-t border-border px-3 py-2 text-left text-xs text-primary"
              type="button"
              disabled={saving || !!savedId}
              onClick={() => {
                setCatalogQuery("");
                setCatalogList(kind);
              }}
            >
              <Plus size={14} />
              Adicionar {label.toLowerCase()}
            </button>
          }
        />
      </Field>
    );
  }
  return (
    <>
      <Modal
        open
        onClose={() => {
          if (!saving) onClose();
        }}
        title={
          invoiceId
            ? "Editar Fatura de Assinatura"
            : initial && !copy
              ? "Editar Lançamento Financeiro"
              : "Novo Lançamento Financeiro"
        }
        size="xl"
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-3">
            {initial && !copy ? (
              <div className="text-[11px] leading-4 text-muted-foreground sm:text-xs sm:leading-5">
                <div>
                  <strong className="text-foreground">Criado:</strong>{" "}
                  {displayDateTime(initial.createdAt)}
                </div>
                <div>
                  <strong className="text-foreground">Editado:</strong>{" "}
                  {initial.updatedAt ? displayDateTime(initial.updatedAt) : "-"}
                </div>
              </div>
            ) : (
              <span />
            )}
            <div className="ml-auto flex items-center gap-2">
              <Button variant="secondary" size="sm" onClick={onClose} disabled={saving}>
                Cancelar
              </Button>
              <Button size="sm" onClick={() => void save()} disabled={saving}>
                {saving ? "Salvando..." : initial && !copy ? "Salvar alterações" : "Salvar"}
              </Button>
            </div>
          </div>
        }
      >
        <fieldset disabled={saving || !!savedId} className="financial-entry-form space-y-3">
          <section className="space-y-3 border-b border-border pb-3">
            <h3 className="font-semibold">Informações principais</h3>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <div className="min-w-0 md:col-span-2">
                <Field label="Tipo de lançamento *">
                  <div className="flex min-w-0 gap-1 lg:gap-3">
                    {(
                      [
                        ["RECEIPT", "Receita", ArrowUp],
                        ["EXPENSE", "Despesa", ArrowDown],
                      ] as const
                    ).map(([v, t, Icon]) => (
                      <button
                        key={v}
                        type="button"
                        aria-pressed={nature === v}
                        onClick={() => {
                          setNature(v);
                          setCategoryId("");
                        }}
                        style={{ borderRadius: "8px" }}
                        className={`flex h-10 min-w-0 flex-1 lg:flex-none lg:w-[calc(30%-1.2px)] items-center justify-center gap-1 px-1 sm:px-2 md:gap-2 rounded-lg border text-sm focus-visible:outline-none focus-visible:shadow-none focus-visible:border-current ${nature === v ? (v === "EXPENSE" ? "border-red-400 bg-red-50 text-red-600" : "border-emerald-400 bg-emerald-50 text-emerald-600") : "border-border bg-card text-muted-foreground"}`}
                      >
                        <Icon
                          size={16}
                          className={`shrink-0 ${v === "EXPENSE" ? "text-red-500" : "text-emerald-500"}`}
                        />
                        <span className="text-foreground">{t}</span>
                      </button>
                    ))}
                  </div>
                </Field>
              </div>
              <div className="min-w-0 md:col-start-4">
                <Field label="Status">
                  <InstanceFilterSelect
                    className="[&>button]:!rounded-[12px]"
                    value={status}
                    onChange={setStatus}
                    showAllOption={false}
                    options={[
                      { value: "OPEN", label: "Pendente", color: "#f59e0b" },
                      { value: "PAID", label: "Paga", color: "#10b981" },
                      { value: "RELEASED", label: "Liberada", color: "#3b82f6" },
                    ]}
                  />
                </Field>
              </div>
              <div className="col-span-2 md:col-span-2">
                <Field label="Cliente / Fornecedor *">
                  <LocalSearch
                    label="Cliente / Fornecedor"
                    value={customerId}
                    onChange={setCustomerId}
                    options={availableCustomers.map((c) => ({ id: c.id, name: c.name }))}
                    placeholder="Selecione..."
                    leading={<Search size={16} />}
                  />
                </Field>
              </div>
              <div className="col-span-2 grid min-w-0 grid-cols-[minmax(0,35fr)_minmax(0,65fr)] gap-3 sm:grid-cols-[minmax(0,3fr)_minmax(0,7fr)] md:col-span-2">
                <Field label="Nº Doc *" mobileLabel="Nº Doc">
                  <Input
                    value={documentNumber}
                    onChange={(e) => setDocumentNumber(e.target.value)}
                    maxLength={100}
                  />
                </Field>
                <Field label="ID da assinatura">
                  <Input readOnly value={initial?.subscriptionId ?? ""} />
                </Field>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {catalogField(
                initial && !copy ? "Natureza / Categoria" : "Natureza",
                "CATEGORY",
                categoryId,
                setCategoryId,
              )}
              {catalogField("Centro de custo", "COST_CENTER", costCenterId, setCostCenterId)}
              {catalogField(
                "Forma de pagamento",
                "PAYMENT_METHOD",
                paymentMethodId,
                setPaymentMethodId,
              )}
            </div>
          </section>
          <section className="space-y-3 border-b border-border pb-3">
            <h3 className="font-semibold">Datas</h3>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Field label="Data de emissão *" mobileLabel="Dt. Emissão">
                <DateInput readOnly={false} value={issuedAt} onChange={setIssuedAt} />
              </Field>
              <Field label="Data de vencimento *" mobileLabel="Dt. Vencimento">
                <DateInput readOnly={false} value={dueAt} onChange={setDueAt} />
              </Field>
              <Field label="Competência *">
                <div className="relative">
                  <Input
                    type="month"
                    aria-label="Competência"
                    className="opacity-0 sm:opacity-100"
                    value={competence}
                    onChange={(e) => setCompetence(e.target.value)}
                  />
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 flex items-center justify-between gap-2 rounded-xl border border-border bg-control px-3 text-sm sm:hidden"
                  >
                    <span>
                      {competence
                        ? `${["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"][Number(competence.slice(5, 7)) - 1]}/${competence.slice(0, 4)}`
                        : "MMM / AAAA"}
                    </span>
                    <CalendarDays size={16} className="shrink-0 text-muted-foreground" />
                  </span>
                </div>
              </Field>
              <Field label="Pagamento recorrente">
                <button
                  type="button"
                  role="switch"
                  aria-checked={recurring}
                  onClick={() => setRecurring((v) => !v)}
                  className="flex h-10 items-center gap-3 text-sm"
                >
                  <span
                    data-toggle-track
                    className={`relative h-6 w-11 rounded-full ${recurring ? "bg-primary" : "bg-muted"}`}
                  >
                    <span
                      className={`absolute left-0 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${recurring ? "translate-x-[22px]" : "translate-x-0.5"}`}
                    />
                  </span>
                  {recurring ? "Sim" : "Não"}
                </button>
              </Field>
            </div>
          </section>
          <section className="space-y-3 border-b border-border pb-3">
            <h3 className="font-semibold">Valores</h3>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
              {Object.entries({
                subtotalCents: "Valor Original (R$) *",
                discountCents: "Desconto",
                interestCents: "Juros",
                fineCents: "Multa",
              }).map(([key, label]) => (
                <Field
                  key={key}
                  label={label}
                  labelSuffix={
                    key === "subtotalCents" ? undefined : (
                      <span> ({key === "discountCents" ? "-" : "+"})</span>
                    )
                  }
                >
                  <div className="flex h-10 overflow-hidden rounded-xl border border-border bg-control">
                    <span className="flex items-center border-r border-border px-3 text-sm text-muted-foreground">
                      R$
                    </span>
                    <Input
                      className="min-w-0 rounded-none border-0 bg-transparent text-right shadow-none"
                      inputMode="decimal"
                      value={values[key as keyof typeof values]}
                      onChange={(e) =>
                        setValues((v) => ({ ...v, [key]: maskPlatformMoney(e.target.value) }))
                      }
                    />
                  </div>
                </Field>
              ))}
              <div className="min-w-0">
                <Field label="Valor Líquido" labelSuffix={<span className="text-black"> (=)</span>}>
                  <div
                    className="flex h-10 items-center gap-3 rounded-xl border border-border px-3 text-sm"
                    style={{ backgroundColor: nature === "EXPENSE" ? "#fff1f2" : "#ecfdf5" }}
                  >
                    <span className="flex h-full items-center border-r border-border pr-3">R$</span>
                    <strong>{formatPlatformMoneyInput(total)}</strong>
                  </div>
                </Field>
              </div>
              <Field label="Valor Baixa (R$)">
                <div className="flex h-10 items-center gap-3 rounded-xl border border-border bg-blue-50 px-3 text-sm">
                  <span className="flex h-full items-center border-r border-border pr-3">R$</span>
                  <input
                    aria-label="Valor baixa"
                    className="min-w-0 w-full bg-transparent text-right tabular-nums outline-none"
                    value={formatPlatformMoneyInput(
                      status === "PAID" ? total : copy ? 0 : (initial?.paidCents ?? 0),
                    )}
                    readOnly
                  />
                </div>
              </Field>
            </div>
          </section>
          <section className="space-y-3 border-b border-border pb-3">
            <h3 className="font-semibold">Observações</h3>
            <Textarea
              maxLength={2000}
              value={notes}
              placeholder="Informações adicionais sobre o lançamento..."
              onChange={(e) => setNotes(e.target.value)}
            />
          </section>
          <section className="space-y-3">
            <h3 className="font-semibold">Anexos</h3>
            <label
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (!saving && !savedId) addFiles(Array.from(e.dataTransfer.files));
              }}
              className="flex min-h-20 cursor-pointer items-center justify-center gap-3 rounded-xl border border-dashed border-primary/40 p-3 text-primary"
            >
              <Paperclip size={28} />
              <span className="text-xs">
                Clique para anexar ou arraste os arquivos aqui
                <br />
                <span className="text-muted-foreground">PDF, PNG, JPG ou WebP (máx. 10 MB)</span>
              </span>
              <input
                className="sr-only"
                type="file"
                multiple
                accept="application/pdf,image/png,image/jpeg,image/webp"
                disabled={saving}
                onChange={(e) => {
                  addFiles(Array.from(e.target.files ?? []));
                  e.target.value = "";
                }}
              />
            </label>
            {files.map((f, i) => (
              <p key={i} className="flex items-center justify-between text-xs">
                {f.name}
                <button
                  type="button"
                  disabled={saving}
                  aria-label={`Remover ${f.name}`}
                  onClick={() => setFiles((prev) => prev.filter((_, n) => i !== n))}
                >
                  <X size={16} />
                </button>
              </p>
            ))}
          </section>
        </fieldset>
      </Modal>
      <Modal
        open={!!catalogList && !catalogForm}
        onClose={() => setCatalogList(null)}
        title={catalogList ? catalogTitles[catalogList] : "Cadastros"}
        footer={
          <Button variant="secondary" size="sm" onClick={() => setCatalogList(null)}>
            Fechar
          </Button>
        }
      >
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              {registeredCatalogs.length}{" "}
              {registeredCatalogs.length === 1 ? "registro." : "registros."}
            </p>
            <Button
              size="sm"
              onClick={() =>
                catalogList && setCatalogForm({ kind: catalogList, name: "", nature: "BOTH" })
              }
            >
              <Plus size={16} />
              Incluir
            </Button>
          </div>
          <Field label="Busca">
            <Input
              placeholder="Buscar registro..."
              value={catalogQuery}
              onChange={(e) => setCatalogQuery(e.target.value)}
            />
          </Field>
          <div className="catalog-options-scroll max-h-80 overflow-y-auto rounded-xl border border-border md:max-h-[432px]">
            {registeredCatalogs.length ? (
              registeredCatalogs.map((item) => (
                <div
                  key={item.id}
                  className="flex h-9 items-center gap-2 border-b border-border px-3 text-sm last:border-b-0"
                >
                  <CatalogIcon kind={catalogList!} name={item.name} />
                  <span className="flex min-w-0 flex-1 items-center justify-between gap-2">
                    <span className="truncate">{item.name}</span>
                    {catalogList === "CATEGORY" && (
                      <span className="inline-flex shrink-0 items-center gap-1">
                        {(() => {
                          const n = catalogs.find((c) => c.id === item.id)?.nature;
                          const label =
                            n === "EXPENSE"
                              ? "Despesa"
                              : n === "RECEIPT"
                                ? "Receita"
                                : item.id.startsWith("preset:")
                                  ? nature === "EXPENSE"
                                    ? "Despesa"
                                    : "Receita"
                                  : "Ambos";
                          return (
                            <span
                              role="img"
                              aria-label={label}
                              title={label}
                              className="inline-flex items-center gap-1"
                            >
                              {label !== "Despesa" && (
                                <ArrowUp
                                  size={16}
                                  className={`text-emerald-500 ${nature === "RECEIPT" ? "order-2" : "order-1"}`}
                                  aria-hidden="true"
                                />
                              )}
                              {label !== "Receita" && (
                                <ArrowDown
                                  size={16}
                                  className={`text-red-500 ${nature === "RECEIPT" ? "order-1" : "order-2"}`}
                                  aria-hidden="true"
                                />
                              )}
                            </span>
                          );
                        })()}
                      </span>
                    )}
                  </span>
                  <button
                    type="button"
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center text-muted-foreground hover:text-primary"
                    style={{ background: "transparent", border: "none", boxShadow: "none" }}
                    aria-label={`Editar ${item.name}`}
                    onClick={() =>
                      setCatalogForm({
                        kind: catalogList!,
                        id: item.id.startsWith("preset:") ? undefined : item.id,
                        name: item.name,
                        nature:
                          catalogs.find((c) => c.id === item.id)?.nature ??
                          (item.id.startsWith("preset:") ? nature : "BOTH"),
                      })
                    }
                  >
                    <Pencil size={16} />
                  </button>
                </div>
              ))
            ) : (
              <p className="p-3 text-sm text-muted-foreground">Nenhum cadastro encontrado.</p>
            )}
          </div>
        </div>
      </Modal>
      <Modal
        open={!!catalogForm}
        onClose={() => setCatalogForm(null)}
        title={
          catalogForm
            ? `${catalogForm.id ? "Editar" : "Incluir"} ${{ CATEGORY: "Natureza", COST_CENTER: "Centro de custo", PAYMENT_METHOD: "Forma de pagamento" }[catalogForm.kind]}`
            : "Cadastro"
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setCatalogForm(null)}>
              Cancelar
            </Button>
            <Button
              onClick={async () => {
                if (!catalogForm?.name.trim()) return;
                try {
                  const data = {
                    kind: catalogForm.kind,
                    name: catalogForm.name,
                    nature:
                      catalogForm.kind === "CATEGORY" && catalogForm.nature !== "BOTH"
                        ? catalogForm.nature
                        : undefined,
                  };
                  const item = catalogForm.id
                    ? await api.updateCatalog(catalogForm.id, data)
                    : await api.catalog(data);
                  onCatalog(item);
                  if (item.kind === "CATEGORY") {
                    if (!item.nature || item.nature === nature) setCategoryId(item.id);
                    else if (categoryId === item.id) setCategoryId("");
                  }
                  if (item.kind === "COST_CENTER") setCostCenterId(item.id);
                  if (item.kind === "PAYMENT_METHOD") setPaymentMethodId(item.id);
                  setCatalogForm(null);
                } catch (e) {
                  toast.error((e as Error).message);
                }
              }}
            >
              Salvar
            </Button>
          </>
        }
      >
        <Field label="Nome *">
          <Input
            value={catalogForm?.name ?? ""}
            onChange={(e) => setCatalogForm((v) => (v ? { ...v, name: e.target.value } : null))}
            maxLength={100}
          />
        </Field>
        {catalogForm?.kind === "CATEGORY" && (
          <div role="radiogroup" aria-label="Aplicável a" className="mt-3 grid grid-cols-3 gap-3">
            {[
              ["RECEIPT", "Receita"],
              ["EXPENSE", "Despesa"],
              ["BOTH", "Ambos"],
            ].map(([option, label]) => {
              const selected = (catalogForm.nature ?? "BOTH") === option;
              return (
                <button
                  key={option}
                  type="button"
                  role="radio"
                  style={{ borderRadius: "8px" }}
                  aria-checked={selected}
                  onClick={() => setCatalogForm((v) => (v ? { ...v, nature: option } : v))}
                  className={`relative flex h-[42px] items-center justify-center gap-1 rounded-xl border pl-6 pr-1 py-2 text-sm focus-visible:shadow-none ${selected ? "border-primary bg-card text-foreground" : "border-border bg-control text-foreground"}`}
                >
                  <span aria-hidden="true" className="absolute left-1.5 top-1.5">
                    {selected ? (
                      <CheckCircle2 size={14} className="fill-primary text-white" />
                    ) : (
                      <span className="block h-3.5 w-3.5 rounded-full border border-border bg-card" />
                    )}
                  </span>
                  <span aria-hidden="true" className="flex items-center">
                    {option !== "EXPENSE" && <ArrowUp size={18} className="text-emerald-500" />}
                    {option !== "RECEIPT" && <ArrowDown size={18} className="text-red-500" />}
                  </span>
                  {label}
                </button>
              );
            })}
          </div>
        )}
      </Modal>
    </>
  );
}
function fileBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Não foi possível ler o anexo."));
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.readAsDataURL(file);
  });
}
function EntryDetail({ value, onClose }: { value: FinancialEntry | null; onClose: () => void }) {
  return (
    <FinancialDetailView
      onClose={onClose}
      value={
        value
          ? {
              number: value.documentNumber || "Não informado",
              audit: value.audit ?? { createdAt: value.createdAt, updatedAt: value.updatedAt },
              customer: value.customerNameSnapshot,
              nature: value.nature,
              category: value.categorySnapshot,
              currency: value.currency,
              issuedAt: value.issuedAt,
              dueAt: value.dueAt,
              competence: value.competence,
              status: value.status,
              subtotal: value.subtotalCents,
              discount: value.discountCents,
              interest: value.interestCents,
              fine: value.fineCents,
              total: value.totalCents,
              paid: ledgerEntryRow(value).paidCents,
              payment: value.paymentMethodSnapshot,
              recurring: value.recurring,
              costCenter: value.costCenterSnapshot,
              notes: value.notes,
              subscription: value.subscriptionId,
              attachments: value.attachments,
              history: (value.history ?? []).map((h) => ({
                id: h.id,
                at: h.createdAt,
                actor: h.actorName ?? undefined,
                label:
                  (
                    {
                      CREATED: "Criação",
                      UPDATED: "Alteração",
                      CANCELLED: "Cancelamento",
                      ATTACHMENT_ADDED: "Anexo incluído",
                    } as Record<string, string>
                  )[h.action] ?? h.action,
              })),
            }
          : null
      }
      onDownload={async (id, name) => {
        if (!value) return;
        try {
          const { downloadFinancialAttachment } = await import("@/lib/trixus-api");
          const blob = await downloadFinancialAttachment(value.id, id);
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = name;
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch (e) {
          toast.error((e as Error).message);
        }
      }}
    />
  );
}

function LocalSearch({
  label,
  value,
  onChange,
  options,
  placeholder,
  renderOption,
  leading,
  footer,
}: {
  label: string;
  value: string;
  onChange: (id: string) => void;
  options: { id: string; name: string }[];
  placeholder: string;
  renderOption?: (option: { id: string; name: string }) => React.ReactNode;
  leading?: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const [query, setQuery] = React.useState("");
  return (
    <SearchableSelect
      label={label}
      renderOption={renderOption}
      leading={leading}
      footer={footer}
      fixedFooter={!!footer}
      closeOnFooterClick={!!footer}
      value={value}
      onChange={onChange}
      options={options.filter((o) =>
        searchTextMatches(o.name.toLocaleLowerCase(), query.toLocaleLowerCase()),
      )}
      selectedName={options.find((o) => o.id === value)?.name}
      query={query}
      onQuery={setQuery}
      placeholder={placeholder}
    />
  );
}

async function loadAllEntries() {
  const all: FinancialEntry[] = [];
  for (let page = 1; page <= 100; page++) {
    const rows = await api.list(page);
    all.push(...rows);
    if (rows.length < 100) return all;
  }
  throw new Error("A consulta excedeu o limite de lançamentos.");
}

function CatalogIcon({ kind, name }: { kind: FinancialCatalog["kind"]; name: string }) {
  const key = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  if (kind === "PAYMENT_METHOD" && /pix/.test(key)) {
    return <PixIcon className="shrink-0" />;
  }
  if (kind === "COST_CENTER") {
    const colors: Record<string, string> = {
      diretoria: "#14b8a6",
      comercial: "#f59e0b",
      marketing: "#f97316",
      operacoes: "#eab308",
      suporte: "#10b981",
      financeiro: "#3b82f6",
      administrativo: "#a855f7",
      infraestrutura: "#ec4899",
      "pesquisa e desenvolvimento": "#d946ef",
      outros: "#6b7280",
    };
    return <Circle size={10} fill={colors[key] ?? "#64748b"} color={colors[key] ?? "#64748b"} />;
  }
  const payment = kind === "PAYMENT_METHOD";
  const choices = payment
    ? [
        [/debito/, CreditCard, "#6366f1"],
        [/credito/, CreditCard, "#2563eb"],
        [/boleto/, Barcode, "#334155"],
        [/transfer/, Landmark, "#ef4444"],
        [/dinheiro/, Banknote, "#059669"],
      ]
    : [
        [/mensal/, CalendarDays, "#2563eb"],
        [/aluguel/, Home, "#ef4444"],
        [/energia/, Monitor, "#eab308"],
        [/telefon/, Phone, "#06b6d4"],
        [/internet/, Monitor, "#64748b"],
        [/software|sistema/, Monitor, "#7c3aed"],
        [/marketing|publicidade/, Megaphone, "#ec4899"],
        [/terceiro/, Users, "#6366f1"],
        [/imposto|taxa/, Percent, "#d946ef"],
        [/escritorio/, FileText, "#eab308"],
        [/transporte|viagem/, Truck, "#0ea5e9"],
        [/consultoria/, Briefcase, "#64748b"],
        [/suporte/, Headphones, "#6366f1"],
      ];
  const match = choices.find(([pattern]) => (pattern as RegExp).test(key));
  const Icon = (match?.[1] ?? Circle) as typeof Circle;
  return <Icon size={16} className="shrink-0" style={{ color: String(match?.[2] ?? "#64748b") }} />;
}

const CATALOG_PRESETS: Record<FinancialCatalog["kind"], string[]> = {
  CATEGORY: [
    "Mensalidade",
    "Aluguel",
    "Software / Sistemas",
    "Serviços de Terceiros",
    "Taxas e Impostos",
    "Outros",
  ],
  COST_CENTER: [
    "Diretoria",
    "Comercial",
    "Marketing",
    "Operações",
    "Suporte",
    "Financeiro",
    "Administrativo",
    "Infraestrutura",
    "Pesquisa e Desenvolvimento",
    "Outros",
  ],
  PAYMENT_METHOD: [
    "Dinheiro",
    "PIX",
    "Cartão de débito",
    "Cartão de crédito",
    "Boleto bancário",
    "Transferência bancária",
    "Outros",
  ],
};
function catalogChoices(
  kind: FinancialCatalog["kind"],
  options: FinancialCatalog[],
  nature: string,
) {
  const names = new Set(options.map((o) => o.name.toLocaleLowerCase()));
  const choices = [
    ...options.map((o) => ({ id: o.id, name: o.name })),
    ...(kind === "CATEGORY" && nature === "EXPENSE"
      ? [
          "Aluguel",
          "Energia",
          "Telefonia",
          "Internet",
          "Marketing",
          "Material de Escritório",
          "Viagem",
          "Serviços de Terceiros",
          "Taxas e Impostos",
          "Outros",
        ]
      : CATALOG_PRESETS[kind]
    )
      .filter((name) => !names.has(name.toLocaleLowerCase()))
      .map((name) => ({ id: "preset:" + name, name })),
  ];
  if (kind === "CATEGORY" || kind === "COST_CENTER") {
    choices.sort((a, b) =>
      a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base", numeric: true }),
    );
  }
  if (kind === "PAYMENT_METHOD") {
    const order = CATALOG_PRESETS.PAYMENT_METHOD.map((name) => name.toLocaleLowerCase());
    const rank = (name: string) => {
      const index = order.indexOf(name.toLocaleLowerCase());
      return index < 0 ? order.length - 1.5 : index;
    };
    choices.sort((a, b) => rank(a.name) - rank(b.name));
  }
  return choices;
}
