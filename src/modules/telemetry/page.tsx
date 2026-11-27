import { RecordActionGroup } from "@/components/trixus-library/record-action-group";
import { ColumnSortButton } from "@/components/trixus-library/column-sort";
import {
  columnSortAria,
  nextColumnSort,
  type ColumnSortState,
} from "@/components/trixus-library/column-sort-state";
import { RecordCard, RecordCardSection, RecordCardFooter } from "@/components/trixus-library";
import { SectionStack, PresentationToggleButton } from "@/components/trixus-library";
import {
  DataTable,
  DataTableHeaderCell,
  DataTableHead,
  DataTableRow,
  DataTableBody,
  DataTableCell,
} from "@/components/trixus-library";
import { GridPaginationFooter } from "@/components/trixus-library";
import { DashboardDateInput } from "@/components/dashboard-filters";
import { FilterGrid } from "@/components/trixus-library";
import {
  RefreshButton,
  RefreshLoading,
  RefreshContent,
  useManualRefresh,
} from "@/components/trixus-library";
import { ExportExcelButton } from "@/components/trixus-library";
import { IndicatorCard } from "@/components/trixus-library";
import { DASHBOARD_PERIOD_OPTIONS, datesForOperationalPeriod } from "@/lib/operational-filters";
import type { OperationalPeriod } from "@/lib/trixus-api";
import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { TelemetryLookup } from "./lookup";
import { RecordOccurrenceModal } from "./record-modal";
import {
  Bell,
  CheckCircle2,
  Clock3,
  RefreshCw,
  TriangleAlert,
  Plus,
  Eye,
  LayoutGrid,
  List,
  ChevronLeft,
  ChevronRight,
  Search,
  Building2,
  Car,
} from "lucide-react";
import {
  Card,
  Button,
  Field,
  Input,
  Select,
  Textarea,
  SearchInput,
  Badge,
} from "@/components/trixus-library";
import { ClearFiltersButton } from "@/components/trixus-library";
import { Modal } from "@/components/trixus-library";
import { usePresentedSession } from "@/lib/unified-session-runtime";
import { displayDateTime } from "@/lib/format";
import {
  telemetryManagementApi,
  telemetryApi,
  type TelemetryFilters,
  type TelemetryOccurrence,
  type TelemetryStatus,
} from "./api";
const statusLabels: Record<TelemetryStatus, string> = {
  new: "Nova",
  in_treatment: "Em tratamento",
  awaiting_customer: "Aguardando cliente",
  completed: "Concluída",
};
const periodDateFilters = (period: OperationalPeriod) => {
  const dates = datesForOperationalPeriod(period);
  const end = new Date(dates.end + "T00:00:00");
  end.setDate(end.getDate() + 1);
  return { from: new Date(dates.start + "T00:00:00").toISOString(), to: end.toISOString() };
};
const dateInputValue = (value: string | undefined, inclusiveEnd = false) => {
  if (!value) return "";
  const date = new Date(value);
  if (inclusiveEnd) date.setDate(date.getDate() - 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};
const severityLabels = { normal: "Normal", alert: "Alerta", urgent: "Urgente" };
/** Host must provide resolved entitlement; missing entitlement never starts a request. */
export function TelemetryPage({ licensed = false }: { licensed?: boolean }) {
  const user = usePresentedSession((s) => s.user);
  const allowed =
    licensed &&
    user?.roleKey !== "customer_portal" &&
    Boolean(user?.permissions?.includes("telemetry.read"));
  const manualRefresh = useManualRefresh();
  const [recordOpen, setRecordOpen] = React.useState(false);
  const [period, setPeriod] = React.useState<OperationalPeriod>("today");
  const [filters, setFilters] = React.useState<TelemetryFilters>(() => periodDateFilters("today"));
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(25);
  const [view, setView] = React.useState<"list" | "cards">("list");
  const [selected, setSelected] = React.useState<string | null>(null);
  const [note, setNote] = React.useState("");
  const [error, setError] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  React.useEffect(() => {
    setSelected(null);
    setNote("");
    setError("");
    setPage(1);
    setFilters(periodDateFilters("today"));
    setPeriod("today");
  }, [user?.empresaId, user?.id]);
  const [columnSort, setColumnSort] = React.useState<ColumnSortState>(null);
  const columnKeys: Record<string, string> = {
    Evento: "name",
    Cliente: "customerName",
    Placa: "plate",
    Plataforma: "platformName",
    Classificação: "severity",
    Situação: "status",
    Operador: "operatorName",
    "Data da ocorrência": "occurredAt",
  };
  const toggleColumnSort = (field: string) => {
    setColumnSort((previous) => nextColumnSort(previous, field));
    setPage(1);
  };
  const list = useQuery({
    queryKey: ["telemetry", user?.empresaId, user?.id, filters, page, pageSize, columnSort],
    queryFn: ({ signal }) =>
      telemetryApi.list(
        { ...filters, sortBy: columnSort?.field, sortDirection: columnSort?.direction },
        page,
        signal,
        pageSize,
      ),
    enabled: allowed,
  });
  const refs = useQuery({
    queryKey: ["telemetry-references", user?.empresaId, user?.id],
    queryFn: ({ signal }) => telemetryManagementApi.references("", signal),
    enabled: allowed,
  });
  const detail = useQuery({
    queryKey: ["telemetry-detail", user?.empresaId, user?.id, selected],
    queryFn: ({ signal }) => telemetryApi.detail(selected!, signal),
    enabled: allowed && Boolean(selected),
  });
  const r = detail.data;
  const treating = Boolean(user?.permissions?.includes("telemetry.treat"));
  const update = (key: keyof TelemetryFilters, value: string) => {
    setFilters((f) => ({ ...f, [key]: value || undefined }));
    setPage(1);
  };
  async function mutate(work: (record: TelemetryOccurrence) => Promise<unknown>) {
    if (!r || saving) return;
    setSaving(true);
    setError("");
    try {
      await work(r);
      setNote("");
      await Promise.all([list.refetch(), detail.refetch()]);
    } catch {
      setError(
        "Não foi possível atualizar. Confira sua permissão e atualize a ocorrência antes de tentar novamente.",
      );
    } finally {
      setSaving(false);
    }
  }
  if (!allowed)
    return (
      <Card>
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Gestão de Telemetria</h1>
        <p data-screen-subtitle="description" className="mt-2 text-muted-foreground">
          O módulo precisa estar liberado para esta empresa e para seu perfil.
        </p>
      </Card>
    );
  const total = list.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const hasFilters =
    period !== "today" ||
    Object.entries(filters).some(
      ([key, value]) => key !== "from" && key !== "to" && Boolean(value),
    );
  const openRecord = (item: TelemetryOccurrence) => {
    setSelected(item.id);
    setError("");
    setNote("");
  };
  const viewAction = (item: TelemetryOccurrence) => (
    <Button
      variant="secondary"
      size="sm"
      className="!h-9 !w-9 !p-0"
      title="Visualizar ocorrência"
      aria-label={`Visualizar ocorrência ${item.name}`}
      onClick={() => openRecord(item)}
    >
      <Eye className="h-4 w-4" />
    </Button>
  );
  const statusBadge = (status: TelemetryStatus) => (
    <Badge tone={status === "completed" ? "success" : status === "new" ? "info" : "warning"}>
      {statusLabels[status]}
    </Badge>
  );
  const footer = (placement: "integrated" | "cards" = "integrated") => (
    <GridPaginationFooter
      placement={placement}
      visible={list.data?.items.length ?? 0}
      total={total}
      page={page}
      totalPages={pages}
      pageSize={pageSize}
      onPage={setPage}
      onPageSize={(next) => {
        setPageSize(next);
        setPage(1);
      }}
      navigationDisabled={list.isFetching}
      ariaLabelPrefix="alertas"
    />
  );
  const summary = list.data?.summary;
  const indicators = [
    {
      title: "Ocorrências",
      value: summary?.total,
      icon: Bell,
      tone: "bg-blue-500/10 text-blue-600 dark:text-blue-400",
    },
    {
      title: "Novas",
      value: summary?.statuses.new,
      icon: TriangleAlert,
      tone: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
    },
    {
      title: "Em tratamento",
      value: summary?.statuses.in_treatment,
      icon: Clock3,
      tone: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
    },
    {
      title: "Aguardando cliente",
      value: summary?.statuses.awaiting_customer,
      icon: Clock3,
      tone: "bg-orange-500/10 text-orange-600 dark:text-orange-400",
    },
    {
      title: "Concluídas",
      value: summary?.statuses.completed,
      icon: CheckCircle2,
      tone: "bg-teal-500/10 text-teal-600 dark:text-teal-400",
    },
  ];
  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Central de Alertas</h1>
          <p data-screen-subtitle="count" className="text-sm text-muted-foreground">
            {total} registros
          </p>
        </div>
        <div data-section-header-actions className="flex flex-wrap justify-end gap-2">
          <RefreshButton
            refresh={manualRefresh}
            fetching={list.isFetching}
            onRefresh={() => list.refetch({ throwOnError: true })}
          />
          {user?.permissions?.includes("telemetry.ingest") && (
            <Button size="sm" onClick={() => setRecordOpen(true)}>
              <Plus className="h-4 w-4" />
              Registrar ocorrência
            </Button>
          )}
        </div>
      </div>
      <SectionStack>
        <Card>
          <FilterGrid className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div className="sm:col-span-2">
              <Field label="Busca">
                <SearchInput
                  value={filters.search ?? ""}
                  placeholder="Buscar por cliente, placa ou evento..."
                  onChange={(value) => update("search", value)}
                />
              </Field>
            </div>
            <Field label="Classificação">
              <Select
                value={filters.severity ?? ""}
                onChange={(e) => update("severity", e.target.value)}
              >
                <option value="">Todas</option>
                {Object.entries(severityLabels).map(([v, label]) => (
                  <option key={v} value={v}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Situação">
              <Select
                value={filters.status ?? ""}
                onChange={(e) => update("status", e.target.value)}
              >
                <option value="">Todas</option>
                {Object.entries(statusLabels).map(([v, label]) => (
                  <option key={v} value={v}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>
            {(
              [
                ["customerId", "Cliente", "customers"],
                ["integrationId", "Plataforma", "integrations"],
                ["vehicleId", "Veículo", "vehicles"],
                ["membershipId", "Operador", "operators"],
              ] as const
            ).map(([key, label, kind]) => (
              <TelemetryLookup
                key={key}
                label={label}
                kind={kind}
                value={filters[key] ?? ""}
                onChange={(id) => update(key, id)}
              />
            ))}
            <Field label="Código do evento">
              <Input
                value={filters.eventCode ?? ""}
                onChange={(e) => update("eventCode", e.target.value)}
                placeholder="Código na origem..."
              />
            </Field>
            <Field label="Período">
              <Select
                aria-label="Período"
                value={period}
                onChange={(event) => {
                  const next = event.target.value as OperationalPeriod;
                  setPeriod(next);
                  if (next !== "custom") {
                    setFilters((current) => ({ ...current, ...periodDateFilters(next) }));
                    setPage(1);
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
            <Field label="Data inicial">
              <DashboardDateInput
                readOnly={period !== "custom"}
                value={dateInputValue(filters.from)}
                onChange={(value) =>
                  update("from", value ? new Date(value + "T00:00:00").toISOString() : "")
                }
              />
            </Field>
            <Field label="Data final">
              <DashboardDateInput
                readOnly={period !== "custom"}
                value={dateInputValue(filters.to, true)}
                onChange={(value) =>
                  update(
                    "to",
                    value
                      ? (() => {
                          const end = new Date(value + "T00:00:00");
                          end.setDate(end.getDate() + 1);
                          return end.toISOString();
                        })()
                      : "",
                  )
                }
              />
            </Field>
            {hasFilters && (
              <ClearFiltersButton
                onClick={() => {
                  setFilters(periodDateFilters("today"));
                  setPeriod("today");
                  setPage(1);
                }}
              />
            )}
          </FilterGrid>
        </Card>
        <RefreshContent refreshing={manualRefresh.refreshing}>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            {indicators.map(({ title, value, icon: Icon, tone }) => (
              <IndicatorCard
                key={title}
                label={title}
                value={value === undefined ? "—" : value.toLocaleString("pt-BR")}
                icon={<Icon />}
                iconClassName={tone}
              />
            ))}
          </div>
          {list.isError && list.data && (
            <Card>
              <p role="alert" className="text-sm text-destructive">
                Não foi possível atualizar as ocorrências. Os dados exibidos pertencem à última
                consulta concluída.
              </p>
            </Card>
          )}
          <div data-listing-toolbar className="flex justify-end gap-1">
            <ExportExcelButton
              fileName="central-alertas"
              headers={[
                "Evento",
                "Código na origem",
                "Cliente",
                "Placa",
                "Plataforma",
                "Classificação",
                "Situação",
                "Operador",
                "Data da ocorrência",
              ]}
              rows={(list.data?.items ?? []).map((row) => [
                row.name,
                row.externalEventId,
                row.customerName,
                row.plate,
                row.platformName,
                severityLabels[row.severity],
                statusLabels[row.status],
                row.operatorName,
                displayDateTime(row.occurredAt),
              ])}
              disabled={list.isFetching || list.isError}
            />
            {[
              { mode: "cards" as const, Icon: LayoutGrid, label: "Apresentação em cards" },
              { mode: "list" as const, Icon: List, label: "Apresentação em lista" },
            ].map(({ mode, Icon, label }) => (
              <PresentationToggleButton
                key={mode}
                mode={mode}
                variant={view === mode ? "primary" : "secondary"}
                title={label}
                aria-label={label}
                aria-pressed={view === mode}
                onClick={() => setView(mode)}
              />
            ))}
          </div>
          {list.isPending ? (
            <Card>
              <p role="status">Carregando ocorrências...</p>
            </Card>
          ) : list.isError && !list.data ? (
            <Card>
              <p role="alert">Não foi possível carregar as ocorrências.</p>
              <Button variant="secondary" onClick={() => void list.refetch()}>
                Tentar novamente
              </Button>
            </Card>
          ) : !list.data?.items.length ? (
            <Card className="grid min-h-48 place-content-center text-center">
              <Bell className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
              <h2 className="font-semibold">Nenhuma ocorrência encontrada</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Ajuste os filtros ou registre uma ocorrência.
              </p>
            </Card>
          ) : view === "list" ? (
            <Card padding={false} className="overflow-hidden">
              <div className="overflow-x-auto">
                <DataTable className="w-full min-w-[1000px] text-left text-sm">
                  <DataTableHead className="border-b border-border bg-surface-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    <DataTableRow>
                      {[
                        "Evento",
                        "Cliente",
                        "Placa",
                        "Plataforma",
                        "Classificação",
                        "Situação",
                        "Operador",
                        "Data da ocorrência",
                        "Ações",
                      ].map((label) => (
                        <DataTableHeaderCell
                          key={label}
                          aria-sort={columnSortAria(columnSort, columnKeys[label])}
                          className={`whitespace-nowrap px-4 py-3 ${label === "Ações" ? "w-px text-center" : ""}`}
                        >
                          {label === "Ações" ? (
                            label
                          ) : (
                            <ColumnSortButton
                              label={label}
                              direction={
                                columnKeys[label] && columnSort?.field === columnKeys[label]
                                  ? columnSort.direction
                                  : undefined
                              }
                              onClick={() => toggleColumnSort(columnKeys[label])}
                            />
                          )}
                        </DataTableHeaderCell>
                      ))}
                    </DataTableRow>
                  </DataTableHead>
                  <DataTableBody>
                    {list.data.items.map((item) => (
                      <DataTableRow
                        key={item.id}
                        className="border-b border-border transition last:border-b-0 hover:bg-muted/40"
                      >
                        <DataTableCell className="px-4 py-3">
                          <p className="font-medium">{item.name}</p>
                          <p className="text-xs text-muted-foreground">{item.externalEventId}</p>
                        </DataTableCell>
                        <DataTableCell className="px-4 py-3">
                          {item.customerName ?? "Não informado"}
                        </DataTableCell>
                        <DataTableCell className="whitespace-nowrap px-4 py-3">
                          {item.plate ?? "Não informado"}
                        </DataTableCell>
                        <DataTableCell className="px-4 py-3">
                          {item.platformName ?? "Não informado"}
                        </DataTableCell>
                        <DataTableCell className="px-4 py-3">
                          <Badge
                            tone={
                              item.severity === "urgent"
                                ? "destructive"
                                : item.severity === "alert"
                                  ? "warning"
                                  : "default"
                            }
                          >
                            {severityLabels[item.severity]}
                          </Badge>
                        </DataTableCell>
                        <DataTableCell className="px-4 py-3">
                          {statusBadge(item.status)}
                        </DataTableCell>
                        <DataTableCell className="px-4 py-3">
                          {item.operatorName ?? "Não atribuído"}
                        </DataTableCell>
                        <DataTableCell className="whitespace-nowrap px-4 py-3">
                          {displayDateTime(item.occurredAt)}
                        </DataTableCell>
                        <DataTableCell data-record-actions className="px-4 py-3">
                          <RecordActionGroup>{viewAction(item)}</RecordActionGroup>
                        </DataTableCell>
                      </DataTableRow>
                    ))}
                  </DataTableBody>
                </DataTable>
              </div>
              {footer()}
            </Card>
          ) : (
            <>
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {list.data.items.map((item) => (
                  <RecordCard
                    key={item.id}
                    padding={false}
                    className="flex min-w-0 flex-col overflow-hidden"
                  >
                    <RecordCardSection className="p-4">
                      <div className="flex items-start justify-between gap-3">
                        <h2 className="min-w-0 break-words text-sm font-semibold">{item.name}</h2>
                        {statusBadge(item.status)}
                      </div>
                      <div className="mt-2 space-y-1 text-sm text-muted-foreground">
                        <p className="flex items-center gap-2">
                          <Building2 className="h-4 w-4 shrink-0" />
                          {item.customerName ?? "Não informado"}
                        </p>
                        <p className="flex items-center gap-2">
                          <Car className="h-4 w-4 shrink-0" />
                          {item.plate ?? "Não informado"}
                        </p>
                        <p>Plataforma: {item.platformName ?? "Não informado"}</p>
                        <p>Classificação: {severityLabels[item.severity]}</p>
                        <p>Operador: {item.operatorName ?? "Não atribuído"}</p>
                        <p className="text-xs">{displayDateTime(item.occurredAt)}</p>
                      </div>
                    </RecordCardSection>
                    <RecordCardFooter
                      data-record-actions
                      className="mx-4 mt-auto flex justify-end border-t border-border py-2"
                    >
                      <RecordActionGroup>{viewAction(item)}</RecordActionGroup>
                    </RecordCardFooter>
                  </RecordCard>
                ))}
              </div>
              {footer("cards")}
            </>
          )}
        </RefreshContent>
      </SectionStack>
      {recordOpen && (
        <RecordOccurrenceModal
          references={refs.data}
          onClose={() => setRecordOpen(false)}
          onSaved={async () => {
            setRecordOpen(false);
            await list.refetch();
          }}
        />
      )}
      {selected && (
        <Modal open title="Detalhes da ocorrência" onClose={() => setSelected(null)}>
          {detail.isError ? (
            <p>Não foi possível carregar esta ocorrência.</p>
          ) : !r ? (
            <p>Carregando…</p>
          ) : (
            <div className="space-y-3">
              <div>
                <h2 className="font-semibold">{r.name}</h2>
                <p className="text-sm">
                  {severityLabels[r.severity]} · {statusLabels[r.status]}
                </p>
                <p className="text-xs text-muted-foreground">
                  Ocorrência: {displayDateTime(r.occurredAt)} · Recebimento:{" "}
                  {displayDateTime(r.receivedAt)}
                </p>
              </div>
              <div className="grid gap-2 text-sm sm:grid-cols-2">
                <p>Cliente: {r.customerName}</p>
                <p>
                  Veículo: {r.plate} · {r.vehicleName}
                </p>
                <p>Plataforma: {r.platformName}</p>
                <p>Operador: {r.operatorName ?? "Não atribuído"}</p>
              </div>
              <ol className="space-y-3">
                {r.timeline.map((entry) => (
                  <li key={entry.id} className="border-l-2 border-primary pl-3">
                    <time className="text-xs text-muted-foreground">
                      {displayDateTime(entry.at)}
                    </time>
                    <p className="whitespace-pre-wrap break-words text-sm">{entry.text}</p>
                  </li>
                ))}
              </ol>
              {treating && r.status !== "completed" && (
                <>
                  <TelemetryLookup
                    kind="operators"
                    label="Operador responsável"
                    value={r.assignedMembershipId ?? ""}
                    disabled={saving}
                    onChange={(id) => {
                      if (id) void mutate((record) => telemetryApi.assign(record, id));
                    }}
                  />
                  <Field label="Observação / motivo de conclusão">
                    <Textarea
                      maxLength={2000}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                    />
                  </Field>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="secondary"
                      disabled={saving || !note.trim()}
                      onClick={() => void mutate((record) => telemetryApi.note(record, note))}
                    >
                      Adicionar observação
                    </Button>
                    {r.status === "new" && (
                      <Button
                        disabled={saving}
                        onClick={() => void mutate((record) => telemetryApi.claim(record))}
                      >
                        Assumir tratamento
                      </Button>
                    )}
                    {r.status === "in_treatment" && (
                      <Button
                        variant="secondary"
                        disabled={saving}
                        onClick={() =>
                          void mutate((record) => telemetryApi.status(record, "awaiting_customer"))
                        }
                      >
                        Aguardar cliente
                      </Button>
                    )}
                    {r.status === "awaiting_customer" && (
                      <Button
                        variant="secondary"
                        disabled={saving}
                        onClick={() =>
                          void mutate((record) => telemetryApi.status(record, "in_treatment"))
                        }
                      >
                        Retomar tratamento
                      </Button>
                    )}
                    {r.status !== "new" && (
                      <Button
                        disabled={saving || !note.trim()}
                        onClick={() =>
                          void mutate((record) => telemetryApi.status(record, "completed", note))
                        }
                      >
                        Concluir ocorrência
                      </Button>
                    )}
                  </div>
                </>
              )}
              {error && (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
