import { NumberInput } from "@/components/trixus-library/typed-inputs";
import { matchesSearch as searchTextMatches } from "@/lib/search-text";
import { RecordActionGroup } from "@/components/trixus-library/record-action-group";
import { ColumnSortButton } from "@/components/trixus-library/column-sort";
import {
  columnSortAria,
  nextColumnSort,
  sortTableRecords,
  type ColumnSortState,
} from "@/components/trixus-library/column-sort-state";
import { RecordCard } from "@/components/trixus-library";
import { PresentationToggleButton } from "@/components/trixus-library";
import {
  DataTable,
  DataTableHead,
  DataTableRow,
  DataTableBody,
  DataTableCell,
} from "@/components/trixus-library";
import { GridPaginationFooter } from "@/components/trixus-library";
import { RefreshContent, useManualRefresh } from "@/components/trixus-library";
import { RecordActionsHeader } from "@/components/trixus-library";
import { FilterGrid } from "@/components/trixus-library";
import { recordCountLabel } from "@/lib/record-count-label";
import { ExportExcelButton } from "@/components/trixus-library";
import { registrationSaveLabel } from "@/lib/registration-button";
import { TaskManagementPage } from "@/components/task-management/task-management-page";
import { taskManagementApi } from "@/lib/task-management";
import { selectableConnections } from "@/lib/connection-options";
import * as React from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  CalendarClock,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Copy,
  Eye,
  LayoutGrid,
  List,
  MessageCircle,
  Paperclip,
  Pencil,
  Plus,
  Search,
  TicketCheck,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { AppShell, PageContainer } from "@/components/app-shell";
import { DeletionConfirmDialog } from "@/components/trixus-library";
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  InstanceFilterSelect,
  SearchInput,
  SectionHeader,
  Select,
  Textarea,
} from "@/components/trixus-library";
import { Modal } from "@/components/trixus-library";
import {
  schedulesApi,
  connectionsApi,
  crmApi,
  organizationApi,
  type ApiContact,
  type ApiDepartment,
  type ApiMessagingConnection,
  type ApiUserMembership,
} from "@/lib/trixus-api";
import { displayDateTime, num } from "@/lib/format";
import { useQuery, useQueryClient } from "@tanstack/react-query";

export const Route = createFileRoute("/chat/agendamentos")({
  component: SchedulingPage,
  validateSearch: (search: Record<string, unknown>) => ({
    taskId: typeof search.taskId === "string" ? search.taskId : undefined,
  }),
});

import { scheduleOrigin, type ApiSchedule as Schedule } from "@/lib/schedule-types";
type ScheduleType = Schedule["type"];
import { usePresentedSession as useSession } from "@/lib/unified-session-runtime";
import { connectRealtime, onRealtimeEvent } from "@/lib/realtime/client";
import { useIsMobile } from "@/hooks/use-mobile";
import { requiredFieldClassName, showRequiredFieldsToast } from "@/lib/required-fields";
const STORAGE_KEY = "trixus.schedules";
const DEFAULT_PAGE_SIZE = 25;
const PAGE_SIZE_OPTIONS = [25, 50, 100] as const;

function SchedulingPage() {
  const user = useSession((state) => state.user);
  const search = Route.useSearch();
  const navigate = useNavigate();
  return (
    <AppShell>
      <PageContainer compensateScrollbar>
        <TaskManagementPage
          notificationsOnly
          key={`${user?.empresaId}:${user?.id}`}
          initialTaskId={search.taskId}
          onTaskLocated={() =>
            navigate({ to: "/chat/agendamentos", search: { taskId: undefined }, replace: true })
          }
        />
      </PageContainer>
    </AppShell>
  );
}

function LegacySchedulingPage({ onReturn }: { onReturn?: () => void }) {
  const manualRefresh = useManualRefresh();
  const user = useSession((state) => state.user);
  const canCreate = user?.permissions?.includes("schedules.create") ?? false;
  const canUpdate = user?.permissions?.includes("schedules.update") ?? false;
  const canDelete = user?.permissions?.includes("schedules.delete") ?? false;
  const canRead = user?.permissions?.includes("schedules.read") ?? false;
  const qc = useQueryClient();
  const schedulesKey = ["trixus", "schedules", user?.empresaId, "SCHEDULES"];
  const {
    data: items = [],
    isLoading,
    error: loadError,
    refetch: refetchSchedules,
    isFetching: schedulesFetching,
  } = useQuery({
    queryKey: schedulesKey,
    queryFn: () => schedulesApi.list({ origin: "SCHEDULES" }),
    enabled: !!user,
    refetchInterval: 15000,
    refetchOnWindowFocus: "always",
  });
  const [saving, setSaving] = React.useState(false);
  const [legacyItems, setLegacyItems] = React.useState<Schedule[]>(() => readSchedules());
  React.useEffect(() => {
    if (!user) return;
    void connectRealtime();
    return onRealtimeEvent((event) => {
      if (event.event === "schedule.updated")
        void qc.invalidateQueries({ queryKey: ["trixus", "schedules", user.empresaId] });
    });
  }, [qc, user]);
  const [columnSort, setColumnSort] = React.useState<ColumnSortState>(null);
  const [query, setQuery] = React.useState("");
  const [type, setType] = React.useState("");
  const [status, setStatus] = React.useState("");
  const [connectionId, setConnectionId] = React.useState("");
  const [departmentId, setDepartmentId] = React.useState("");
  const isMobile = useIsMobile();
  const [viewMode, setViewMode] = React.useState<"cards" | "list">("list");
  const viewModeTouched = React.useRef(false);
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(DEFAULT_PAGE_SIZE);
  const [editing, setEditing] = React.useState<Schedule | null>(null);
  const [viewing, setViewing] = React.useState<Schedule | null>(null);
  const [removing, setRemoving] = React.useState<Schedule | null>(null);
  const hasFilters = Boolean(query.trim() || type || status || connectionId || departmentId);
  const clearFilters = () => {
    setQuery("");
    setType("");
    setStatus("");
    setConnectionId("");
    setDepartmentId("");
    setPage(1);
  };
  React.useEffect(() => {
    if (isMobile) {
      setViewMode("cards");
      return;
    }
    if (!viewModeTouched.current) setViewMode("list");
  }, [isMobile]);
  const { data: connections = [] } = useQuery({
    queryKey: ["trixus", "messaging-connections"],
    queryFn: connectionsApi.list,
  });
  const { data: departments = [] } = useQuery({
    queryKey: ["trixus", "departments"],
    queryFn: organizationApi.listDepartments,
  });

  const screenItems = items.filter((item) => scheduleOrigin(item) === "SCHEDULES");
  const filtered = screenItems.filter(
    (item) =>
      (!query ||
        searchTextMatches(
          `${item.identifier} ${item.title} ${item.destination}`.toLowerCase(),
          query.toLowerCase(),
        )) &&
      (!type || item.type === type) &&
      (!status || item.status === status) &&
      (!connectionId || item.connectionId === connectionId) &&
      (!departmentId || item.departmentId === departmentId),
  );
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const pageSafe = Math.min(page, totalPages);
  const ordered = sortTableRecords(filtered, columnSort, (item, field) => {
    switch (field) {
      case "Tipo":
        return item.type === "message" ? "Mensagem" : "Tarefa";
      case "Título":
        return item.title;
      case "Destino":
        return item.destination || "Sistema";
      case "Agendamento":
        return Date.parse(item.scheduledAt);
      case "Recorrência":
        return { once: "Única", weekly: "Semanal", monthly: "Mensal" }[item.recurrence];
      case "Entrega":
        return item.delivery ? "Sim" : "Não";
      case "Status":
        return item.status === "completed" ? "Concluída" : "Pendente";
      default:
        return "";
    }
  });
  const paginated = ordered.slice((pageSafe - 1) * pageSize, pageSafe * pageSize);

  React.useEffect(() => {
    setPage(1);
  }, [query, type, status, connectionId, departmentId, pageSize]);

  const save = async (item: Schedule) => {
    if (saving) return;
    setSaving(true);
    try {
      await schedulesApi.save({ ...item, origin: "SCHEDULES" });
      await qc.invalidateQueries({ queryKey: schedulesKey });
      setEditing(null);
      toast.success("Agendamento salvo.");
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const importLegacy = async () => {
    setSaving(true);
    let remaining = [...legacyItems];
    try {
      for (const item of legacyItems) {
        await schedulesApi.save({ ...item, origin: "SCHEDULES" });
        remaining = remaining.filter((entry) => entry.id !== item.id);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(remaining));
        setLegacyItems(remaining);
      }
      toast.success("Agendamentos importados para a organização atual.");
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      await qc.invalidateQueries({ queryKey: schedulesKey });
      setSaving(false);
    }
  };
  return (
    <AppShell>
      <PageContainer>
        <SectionHeader
          stackActionsOnMobile
          title="Agendamentos"
          subtitle={recordCountLabel(screenItems.length)}
          actions={
            <div
              data-schedule-header-actions
              className="flex flex-nowrap items-center justify-end gap-2"
            >
              {onReturn && (
                <Button size="sm" variant="outline" onClick={onReturn}>
                  Gestão de Tarefas
                </Button>
              )}
              {canCreate && (
                <Button variant="primary" size="sm" onClick={() => setEditing(blankSchedule())}>
                  <Plus className="h-3.5 w-3.5" /> Novo Agendamento
                </Button>
              )}
            </div>
          }
        />
        {loadError && (
          <Alert tone="destructive" title="Não foi possível carregar os agendamentos">
            {(loadError as Error).message}
          </Alert>
        )}
        {isLoading && <p className="text-sm text-muted-foreground">Carregando agendamentos…</p>}
        {canCreate && legacyItems.length > 0 && (
          <Card className="mb-3 space-y-2 p-4">
            <p className="text-sm">
              Existem {legacyItems.length} agendamentos antigos salvos somente neste navegador.
              Importe os registros que pertencem à organização {user?.empresaNome} para acessá-los
              em outros dispositivos.
            </p>
            <Button disabled={saving} onClick={() => void importLegacy()}>
              Importar para {user?.empresaNome || "a organização atual"}
            </Button>
          </Card>
        )}
        <Card className="mb-3 p-4">
          <FilterGrid
            clearFilters={{ active: hasFilters, onClear: clearFilters }}
            className="grid grid-cols-2 gap-3 xl:grid-cols-[minmax(16rem,1fr)_10rem_10rem_12rem_12rem_auto]"
          >
            <div className="col-span-2 xl:col-span-1">
              <Field label="Busca">
                <SearchInput
                  value={query}
                  onChange={setQuery}
                  placeholder="Buscar agendamento..."
                />
              </Field>
            </div>
            <Filter
              label="Tipo"
              value={type}
              onChange={setType}
              options={[
                ["message", "Mensagem"],
                ["task", "Tarefa"],
              ]}
            />
            <Filter
              label="Status"
              value={status}
              onChange={setStatus}
              options={[
                ["pending", "Pendente"],
                ["completed", "Concluída"],
              ]}
            />
            <Field label="Instância">
              <InstanceFilterSelect
                value={connectionId}
                onChange={setConnectionId}
                options={selectableConnections(connections).map((connection) => ({
                  value: connection.id,
                  label: connection.name,
                  color: connection.color,
                }))}
              />
            </Field>
            <Filter
              label="Departamento"
              value={departmentId}
              onChange={setDepartmentId}
              options={departments.map((item) => [item.id, item.name])}
            />
          </FilterGrid>
        </Card>
        <RefreshContent refreshing={manualRefresh.refreshing}>
          <div
            data-listing-toolbar
            className="mb-3 hidden justify-end gap-1 md:flex"
            aria-label="Visualização dos agendamentos"
          >
            <ExportExcelButton
              fileName="agendamentos"
              headers={[
                "Tipo",
                "Título",
                "Conteúdo",
                "Destino",
                "Agendado para",
                "Recorrência",
                "Situação",
              ]}
              rows={paginated.map((row) => [
                row.type === "message" ? "Mensagem" : "Tarefa",
                row.title,
                row.content,
                row.destination,
                displayDateTime(row.scheduledAt),
                row.recurrence,
                row.status === "completed" ? "Concluída" : "Pendente",
              ])}
              disabled={isLoading || Boolean(loadError)}
            />
            <PresentationToggleButton
              mode="cards"
              data-presentation-toggle
              type="button"
              variant={viewMode === "cards" ? "primary" : "secondary"}
              size="icon"
              aria-label="Visualizar agendamentos em cards"
              aria-pressed={viewMode === "cards"}
              title="Cards"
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
              aria-label="Visualizar agendamentos em lista"
              aria-pressed={viewMode === "list"}
              title="Lista"
              onClick={() => {
                viewModeTouched.current = true;
                setViewMode("list");
              }}
            />
          </div>
          {!isLoading && !loadError && !filtered.length && (
            <EmptyState
              icon={<CalendarClock className="h-5 w-5" />}
              title="Nenhum agendamento encontrado"
              description="Ajuste os filtros ou crie um agendamento para começar."
            />
          )}
          {viewMode === "cards" && filtered.length > 0 && (
            <div className="space-y-3">
              <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
                {paginated.map((item) => (
                  <ScheduleMobileCard
                    key={item.id}
                    item={item}
                    connections={connections}
                    departments={departments}
                    onEdit={() => setEditing(item)}
                    onView={() => setViewing(item)}
                    onDuplicate={() =>
                      setEditing({
                        ...item,
                        id: crypto.randomUUID(),
                        identifier: `${item.identifier}-Cópia`,
                        title: `${item.title} - Cópia`,
                        status: "pending",
                      })
                    }
                    onRemove={() => setRemoving(item)}
                    canCreate={canCreate}
                    canUpdate={canUpdate}
                    canDelete={canDelete}
                    canRead={canRead}
                  />
                ))}
              </div>
              <div className="overflow-hidden rounded-xl border border-border">
                <SchedulePagination
                  shown={paginated.length}
                  total={filtered.length}
                  page={pageSafe}
                  totalPages={totalPages}
                  pageSize={pageSize}
                  onPageSizeChange={setPageSize}
                  onPrevious={() => setPage((current) => Math.max(1, current - 1))}
                  onNext={() => setPage((current) => Math.min(totalPages, current + 1))}
                />
              </div>
            </div>
          )}
          {filtered.length > 0 && (
            <Card
              padding={false}
              className={viewMode === "list" ? "hidden overflow-hidden md:block" : "hidden"}
            >
              <div className="overflow-x-auto">
                <DataTable className="min-w-[1050px] w-full text-sm">
                  <DataTableHead className="border-b border-border bg-surface-2 text-left text-[11px] uppercase tracking-widest text-muted-foreground">
                    <DataTableRow>
                      {[
                        "Tipo",
                        "Título",
                        "Destino",
                        "Agendamento",
                        "Recorrência",
                        "Entrega",
                        "Status",
                        "Ações",
                      ].map((label) => (
                        <RecordActionsHeader
                          key={label}
                          className="px-4 py-3 font-medium"
                          aria-sort={
                            label === "Ações" ? undefined : columnSortAria(columnSort, label)
                          }
                        >
                          {label === "Ações" ? (
                            label
                          ) : (
                            <ColumnSortButton
                              label={label}
                              direction={
                                columnSort?.field === label ? columnSort.direction : undefined
                              }
                              onClick={() => {
                                setColumnSort((previous) => nextColumnSort(previous, label));
                                setPage(1);
                              }}
                            />
                          )}
                        </RecordActionsHeader>
                      ))}
                    </DataTableRow>
                  </DataTableHead>
                  <DataTableBody className="divide-y divide-border">
                    {paginated.map((item) => (
                      <ScheduleRow
                        key={item.id}
                        item={item}
                        connections={connections}
                        departments={departments}
                        onEdit={() => setEditing(item)}
                        onView={() => setViewing(item)}
                        onDuplicate={() =>
                          setEditing({
                            ...item,
                            id: crypto.randomUUID(),
                            identifier: `${item.identifier}-Cópia`,
                            title: `${item.title} - Cópia`,
                            status: "pending",
                          })
                        }
                        onRemove={() => setRemoving(item)}
                        canCreate={canCreate}
                        canUpdate={canUpdate}
                        canDelete={canDelete}
                        canRead={canRead}
                      />
                    ))}
                  </DataTableBody>
                </DataTable>
              </div>
              <SchedulePagination
                shown={paginated.length}
                total={filtered.length}
                page={pageSafe}
                totalPages={totalPages}
                pageSize={pageSize}
                onPageSizeChange={setPageSize}
                onPrevious={() => setPage((current) => Math.max(1, current - 1))}
                onNext={() => setPage((current) => Math.min(totalPages, current + 1))}
              />
            </Card>
          )}
        </RefreshContent>
        {(editing && screenItems.some((item) => item.id === editing.id)
          ? canUpdate
          : canCreate) && (
          <ScheduleForm
            item={editing}
            isEditing={Boolean(editing && screenItems.some((item) => item.id === editing.id))}
            connections={connections}
            departments={departments}
            onClose={() => setEditing(null)}
            onSave={save}
            busy={saving}
          />
        )}
        {canRead && viewing && (
          <ScheduleForm
            item={viewing}
            connections={connections}
            departments={departments}
            onClose={() => setViewing(null)}
            onSave={() => undefined}
            busy={false}
            readOnly
          />
        )}
        <DeletionConfirmDialog
          open={!!removing}
          resourceKey={`schedule:${removing?.id ?? "none"}`}
          showRecordDetails={false}
          onOpenChange={(open) => {
            if (!open) setRemoving(null);
          }}
          loadImpact={(signal) => schedulesApi.deletionImpact(removing!.id, signal)}
          onConfirm={({ snapshotToken, signal }) =>
            schedulesApi.remove(removing!.id, snapshotToken, signal)
          }
          onDeleted={() => {
            void qc.invalidateQueries({ queryKey: schedulesKey });
            setRemoving(null);
          }}
          formatError={(error) =>
            error instanceof Error ? error.message : "Não foi possível excluir o agendamento."
          }
        />
      </PageContainer>
    </AppShell>
  );
}

function Filter({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: string[][];
}) {
  return (
    <Field label={label}>
      <Select value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">Todos</option>
        {options.map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </Select>
    </Field>
  );
}

function SchedulePagination({
  shown,
  total,
  page,
  totalPages,
  pageSize,
  onPageSizeChange,
  onPrevious,
  onNext,
}: {
  shown: number;
  total: number;
  page: number;
  totalPages: number;
  pageSize: number;
  onPageSizeChange: (value: number) => void;
  onPrevious: () => void;
  onNext: () => void;
}) {
  return (
    <GridPaginationFooter
      as="footer"
      visible={num(shown)}
      total={num(total)}
      page={page}
      totalPages={totalPages}
      pageSize={pageSize}
      pageSizeOptions={PAGE_SIZE_OPTIONS}
      onPageSize={onPageSizeChange}
      onPage={(next) => (next < page ? onPrevious() : onNext())}
      footerAttributes={{ "data-schedules-grid-footer": true }}
    />
  );
}

function ScheduleMobileCard({
  item,
  connections,
  departments,
  onEdit,
  onView,
  onDuplicate,
  onRemove,
  canCreate,
  canUpdate,
  canDelete,
  canRead,
}: {
  item: Schedule;
  connections: ApiMessagingConnection[];
  departments: ApiDepartment[];
  onEdit: () => void;
  onView: () => void;
  onDuplicate: () => void;
  onRemove: () => void;
  canCreate: boolean;
  canUpdate: boolean;
  canDelete: boolean;
  canRead: boolean;
}) {
  const connection = connections.find((entry) => entry.id === item.connectionId)?.name ?? "—";
  const department = departments.find((entry) => entry.id === item.departmentId)?.name ?? "—";
  const isMessage = item.type === "message";

  return (
    <RecordCard className="p-4">
      <div className="flex items-start gap-3">
        <span
          className={`shrink-0 rounded-lg p-2 text-white ${isMessage ? "bg-emerald-500" : "bg-primary"}`}
        >
          {isMessage ? <MessageCircle className="h-4 w-4" /> : <CheckSquare className="h-4 w-4" />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate font-semibold">{item.title || "Sem título"}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {isMessage ? "Mensagem" : "Tarefa"} · {item.identifier || "Sem identificador"}
              </p>
            </div>
            <Badge tone={item.status === "completed" ? "success" : "warning"}>
              {item.status === "completed" ? "Concluída" : "Pendente"}
            </Badge>
          </div>
          <div className="mt-3 space-y-2 text-sm">
            <p className="flex items-start gap-2">
              <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <span className="min-w-0">{displayDateTime(item.scheduledAt)}</span>
            </p>
            <p className="flex items-start gap-2 text-muted-foreground">
              <MessageCircle className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <span className="min-w-0 break-words">
                {item.destination || "Sistema"} · {department}
              </span>
            </p>
            <p className="flex items-center gap-2 text-muted-foreground">
              <Clock3 className="h-4 w-4 shrink-0 text-primary" />
              {{ once: "Única", weekly: "Semanal", monthly: "Mensal" }[item.recurrence]} ·{" "}
              {connection}
            </p>
          </div>
        </div>
      </div>
      {(canRead || canCreate || canUpdate || canDelete) && (
        <div
          data-record-actions
          className="mt-3 flex justify-end gap-1 border-t border-border pt-3"
        >
          <RecordActionGroup>
            {canRead && (
              <Button
                variant="ghost"
                size="sm"
                title="Visualizar"
                aria-label="Visualizar"
                onClick={onView}
              >
                <Eye className="h-4 w-4" />
              </Button>
            )}
            {canCreate && (
              <Button
                variant="ghost"
                size="sm"
                title="Duplicar"
                aria-label="Duplicar"
                onClick={onDuplicate}
              >
                <Copy className="h-4 w-4" />
              </Button>
            )}
            {canUpdate && (
              <Button variant="ghost" size="sm" title="Editar" aria-label="Editar" onClick={onEdit}>
                <Pencil className="h-4 w-4" />
              </Button>
            )}
            {canDelete && (
              <Button
                variant="ghost"
                size="sm"
                title="Excluir"
                aria-label="Excluir"
                className="trash-action"
                onClick={onRemove}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            )}
          </RecordActionGroup>
        </div>
      )}
    </RecordCard>
  );
}

function ScheduleRow({
  item,
  connections,
  departments,
  onEdit,
  onView,
  onDuplicate,
  onRemove,
  canCreate,
  canUpdate,
  canDelete,
  canRead,
}: {
  item: Schedule;
  connections: ApiMessagingConnection[];
  departments: ApiDepartment[];
  onEdit: () => void;
  onView: () => void;
  onDuplicate: () => void;
  onRemove: () => void;
  canCreate: boolean;
  canUpdate: boolean;
  canDelete: boolean;
  canRead: boolean;
}) {
  const connection = connections.find((entry) => entry.id === item.connectionId)?.name ?? "—";
  const department = departments.find((entry) => entry.id === item.departmentId)?.name ?? "—";
  return (
    <DataTableRow className="hover:bg-surface-1">
      <DataTableCell className="px-4 py-3">
        <div className="flex items-center gap-2">
          {item.type === "message" ? (
            <span className="rounded-lg bg-emerald-500 p-2 text-white">
              <MessageCircle className="h-4 w-4" />
            </span>
          ) : (
            <span className="rounded-lg bg-primary p-2 text-white">
              <CheckSquare className="h-4 w-4" />
            </span>
          )}
          <span className="font-medium">{item.type === "message" ? "Mensagem" : "Tarefa"}</span>
        </div>
      </DataTableCell>
      <DataTableCell className="max-w-48 px-4 py-3">
        <p className="truncate font-medium">{item.title}</p>
        <p className="truncate text-xs text-muted-foreground">{item.content}</p>
      </DataTableCell>
      <DataTableCell className="px-4 py-3">
        <p className="font-medium">{item.destination || "Sistema"}</p>
        <p className="text-xs text-muted-foreground">{department}</p>
      </DataTableCell>
      <DataTableCell className="px-4 py-3">
        <p className="inline-flex items-center gap-1 font-medium">
          <CalendarClock className="h-4 w-4 text-primary" />
          {displayDateTime(item.scheduledAt)}
        </p>
        <p className="text-xs text-muted-foreground">{connection}</p>
      </DataTableCell>
      <DataTableCell className="px-4 py-3">
        <span className="inline-flex items-center gap-1">
          <Clock3 className="h-4 w-4 text-primary" />
          {{ once: "Única", weekly: "Semanal", monthly: "Mensal" }[item.recurrence]}
        </span>
      </DataTableCell>
      <DataTableCell className="px-4 py-3">
        <span className="inline-flex items-center gap-1">
          <TicketCheck className="h-4 w-4 text-primary" />
          Abrir Ticket: {item.delivery ? "Sim" : "Não"}
        </span>
      </DataTableCell>
      <DataTableCell className="px-4 py-3">
        <Badge tone={item.status === "completed" ? "success" : "warning"}>
          {item.status === "completed" ? "Concluída" : "Pendente"}
        </Badge>
      </DataTableCell>
      <DataTableCell className="px-4 py-3">
        <div className="flex gap-1">
          <RecordActionGroup>
            {canRead && (
              <Button
                variant="ghost"
                size="sm"
                title="Visualizar"
                aria-label="Visualizar"
                onClick={onView}
              >
                <Eye className="h-4 w-4" />
              </Button>
            )}
            {canCreate && (
              <Button variant="ghost" size="sm" title="Duplicar" onClick={onDuplicate}>
                <Copy className="h-4 w-4" />
              </Button>
            )}
            {canUpdate && (
              <Button variant="ghost" size="sm" title="Editar" onClick={onEdit}>
                <Pencil className="h-4 w-4" />
              </Button>
            )}
            {canDelete && (
              <Button
                variant="ghost"
                size="sm"
                title="Excluir"
                className="trash-action"
                onClick={onRemove}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            )}
          </RecordActionGroup>
        </div>
      </DataTableCell>
    </DataTableRow>
  );
}
function ScheduleForm({
  item,
  isEditing = false,
  connections,
  departments,
  onClose,
  onSave,
  busy,
  readOnly = false,
}: {
  item: Schedule | null;
  isEditing?: boolean;
  connections: ApiMessagingConnection[];
  departments: ApiDepartment[];
  onClose: () => void;
  onSave: (item: Schedule) => void | Promise<void>;
  busy: boolean;
  readOnly?: boolean;
}) {
  const [form, setForm] = React.useState<Schedule | null>(null);
  const [errors, setErrors] = React.useState<Record<string, boolean>>({});
  const [contactSearch, setContactSearch] = React.useState("");
  const [multipleContacts, setMultipleContacts] = React.useState(false);
  React.useEffect(() => {
    setForm(item);
    setErrors({});
  }, [item]);
  React.useEffect(() => {
    setContactSearch("");
    setMultipleContacts((item?.recipientIds?.length ?? 0) > 1);
  }, [item]);
  const contacts = useQuery({
    queryKey: ["trixus", "schedule-contacts", contactSearch],
    queryFn: () => crmApi.listContacts({ q: contactSearch || undefined, pageSize: 8 }),
    enabled: !!form && form.type === "message" && !readOnly,
  });
  const users = useQuery({
    queryKey: ["trixus", "schedule-users"],
    queryFn: organizationApi.listUsers,
    enabled: !!form && !readOnly,
  });
  if (!form) return null;
  const update = (patch: Partial<Schedule>) => {
    setForm((current) => (current ? { ...current, ...patch } : current));
    setErrors((current) => {
      const next = { ...current };
      if (patch.identifier?.trim()) delete next.identifier;
      if (patch.title?.trim()) delete next.title;
      if (patch.scheduledAt) delete next.scheduledAt;
      if (patch.content?.trim()) delete next.content;
      if (patch.recipientIds?.length) delete next.recipients;
      if (patch.recurrence !== "weekly" || patch.recurrenceDays?.length) delete next.recurrenceDays;
      return Object.keys(next).length === Object.keys(current).length ? current : next;
    });
  };
  const selectedContacts = form.recipients ?? [];
  const selectContact = (contact: ApiContact) => {
    const recipientIds = multipleContacts
      ? Array.from(new Set([...form.recipientIds, contact.id]))
      : [contact.id];
    const selected = multipleContacts
      ? [
          ...selectedContacts.filter((item) => item.id !== contact.id),
          { id: contact.id, name: contact.nome },
        ]
      : [{ id: contact.id, name: contact.nome }];
    update({
      recipientIds,
      recipients: selected,
      destination: selected.map((item) => item.name).join(", "),
    });
    setContactSearch("");
  };
  const removeContact = (contactId: string) => {
    const recipientIds = form.recipientIds.filter((id) => id !== contactId);
    const recipients = selectedContacts.filter((contact) => contact.id !== contactId);
    const destination = recipients.map((contact) => contact.name).join(", ");
    update({ recipientIds, recipients, destination });
  };
  const toggleMultipleContacts = (enabled: boolean) => {
    setMultipleContacts(enabled);
    if (!enabled && form.recipientIds.length > 1) {
      update({
        recipientIds: form.recipientIds.slice(0, 1),
        recipients: selectedContacts.slice(0, 1),
        destination: selectedContacts[0]?.name ?? "",
      });
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={readOnly ? "Visualizar Agendamento" : "Agendamento"}
      description={
        readOnly
          ? "Confira os dados do agendamento em modo somente leitura."
          : "Configure os detalhes do agendamento e programe o envio ou a tarefa."
      }
      size="xl"
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose}>
            {readOnly ? "Fechar" : "Cancelar"}
          </Button>
          {!readOnly && (
            <Button
              variant="primary"
              className="save-action-button"
              disabled={busy}
              onClick={() => {
                const nextErrors: Record<string, boolean> = {};
                const requiredFields: string[] = [];
                if (!form.identifier.trim()) {
                  nextErrors.identifier = true;
                  requiredFields.push("Identificador");
                }
                if (!form.title.trim()) {
                  nextErrors.title = true;
                  requiredFields.push("Título");
                }
                if (!form.scheduledAt) {
                  nextErrors.scheduledAt = true;
                  requiredFields.push("Data e hora");
                }
                if (!form.content.trim()) {
                  nextErrors.content = true;
                  requiredFields.push(form.type === "message" ? "Mensagem" : "Descrição");
                }
                if (form.type === "message" && !form.recipientIds.length) {
                  nextErrors.recipients = true;
                  requiredFields.push("Contato destinatário");
                }
                if (form.recurrence === "weekly" && !form.recurrenceDays.length) {
                  nextErrors.recurrenceDays = true;
                  requiredFields.push("Dias da semana");
                }
                if (requiredFields.length) {
                  setErrors(nextErrors);
                  showRequiredFieldsToast(requiredFields);
                  return;
                }
                onSave(form);
              }}
            >
              {registrationSaveLabel(isEditing)}
            </Button>
          )}
        </>
      }
    >
      <fieldset disabled={readOnly} className="min-w-0 space-y-3 disabled:opacity-80">
        <section className="rounded-lg border border-border p-4">
          <h3 className="mb-3 text-sm font-semibold">Informações gerais</h3>
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Identificador *">
              <Input
                value={form.identifier}
                onChange={(e) => update({ identifier: e.target.value })}
                placeholder="Ex.: AGD-001"
                aria-invalid={Boolean(errors.identifier)}
                className={requiredFieldClassName(Boolean(errors.identifier))}
              />
            </Field>
            <Field label="Tipo de agendamento *">
              <Select
                value={form.type}
                onChange={(e) => {
                  const type = e.target.value as ScheduleType;
                  update({
                    type,
                    ...(type === "task"
                      ? { recipientIds: [], recipients: [], destination: "" }
                      : {}),
                  });
                }}
              >
                <option value="message">Mensagem</option>
                <option value="task">Tarefa</option>
              </Select>
            </Field>
          </div>
        </section>
        {form.type === "message" && (
          <section className="rounded-lg border border-border p-4">
            <h3 className="mb-3 text-sm font-semibold">Destinatário</h3>
            <div className="flex items-end gap-3">
              <div className="min-w-0 flex-1">
                <Field label="Contato *">
                  <SearchInput
                    value={contactSearch}
                    onChange={setContactSearch}
                    placeholder="Buscar contato..."
                    className={requiredFieldClassName(Boolean(errors.recipients))}
                  />
                </Field>
              </div>
              <label className="mb-2 flex shrink-0 items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={multipleContacts}
                  onChange={(event) => toggleMultipleContacts(event.target.checked)}
                  className="h-4 w-4 accent-primary"
                />
                Múltiplos contatos
              </label>
            </div>
            {contacts.isFetching && (
              <p className="mt-2 text-xs text-muted-foreground">Buscando contatos...</p>
            )}
            {!!contactSearch && !contacts.isFetching && (
              <div className="mt-2 max-h-40 overflow-y-auto rounded-lg border border-border bg-surface-1">
                {contacts.data?.items.length ? (
                  contacts.data.items.map((contact) => (
                    <button
                      key={contact.id}
                      type="button"
                      onClick={() => selectContact(contact)}
                      className="flex w-full items-center justify-between gap-3 border-b border-border px-3 py-2 text-left text-sm last:border-0 hover:bg-surface-2"
                    >
                      <span className="font-medium">{contact.nome}</span>
                      <span className="text-xs text-muted-foreground">{contact.telefone}</span>
                    </button>
                  ))
                ) : (
                  <p className="px-3 py-3 text-sm text-muted-foreground">
                    Nenhum contato encontrado.
                  </p>
                )}
              </div>
            )}
            {!!selectedContacts.length && (
              <div className="mt-3 flex flex-wrap gap-2">
                {selectedContacts.map((contact) => (
                  <span
                    key={contact.id}
                    className="inline-flex items-center gap-1 rounded-full border border-primary/25 bg-primary/10 px-2 py-1 text-xs text-primary"
                  >
                    {contact.name}
                    <button
                      type="button"
                      onClick={() => removeContact(contact.id)}
                      aria-label={`Remover ${contact.name}`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </section>
        )}
        <section className="rounded-lg border border-border p-4">
          <Field label={form.type === "message" ? "Mensagem *" : "Descrição *"}>
            <Textarea
              rows={4}
              value={form.content}
              onChange={(e) => update({ content: e.target.value })}
              placeholder={
                form.type === "message"
                  ? "Digite a mensagem que será enviada..."
                  : "Descreva a tarefa..."
              }
              aria-invalid={Boolean(errors.content)}
              className={requiredFieldClassName(Boolean(errors.content))}
            />
          </Field>
          {form.type === "message" && (
            <p className="mt-2 text-xs text-muted-foreground">
              Você pode utilizar variáveis. Consulte o dicionário de variáveis das Instâncias.
            </p>
          )}
          <div className="mt-3">
            <Field label="Título *">
              <Input
                value={form.title}
                onChange={(e) => update({ title: e.target.value })}
                placeholder="Informe um título para o agendamento"
                aria-invalid={Boolean(errors.title)}
                className={requiredFieldClassName(Boolean(errors.title))}
              />
            </Field>
          </div>
        </section>
        <section className="rounded-lg border border-border p-4">
          <h3 className="mb-3 text-sm font-semibold">Quando enviar / Executar</h3>
          <div className="grid gap-3 md:grid-cols-3">
            <Field label="Data e hora *">
              <Input
                type="datetime-local"
                value={form.scheduledAt}
                onChange={(e) => update({ scheduledAt: e.target.value })}
                aria-invalid={Boolean(errors.scheduledAt)}
                className={requiredFieldClassName(Boolean(errors.scheduledAt))}
              />
            </Field>
            <Field label="Recorrência">
              <Select
                value={form.recurrence}
                onChange={(e) => update({ recurrence: e.target.value as Schedule["recurrence"] })}
              >
                <option value="once">Única</option>
                <option value="weekly">Semanal</option>
                <option value="monthly">Mensal</option>
              </Select>
            </Field>
            <Field label="Abrir Ticket">
              <Select
                value={String(form.delivery)}
                onChange={(e) => update({ delivery: e.target.value === "true" })}
              >
                <option value="false">Não</option>
                <option value="true">Sim</option>
              </Select>
            </Field>
          </div>
          {form.recurrence !== "once" && (
            <>
              <div className="mt-3">
                <p className="mb-2 text-xs font-medium text-muted-foreground">
                  {form.recurrence === "weekly" ? "Dias da semana" : "Dia do mês"}
                </p>
                {form.recurrence === "weekly" ? (
                  <div
                    className={`grid gap-2 rounded-lg border border-transparent p-2 sm:grid-cols-4 ${requiredFieldClassName(Boolean(errors.recurrenceDays))}`}
                    aria-invalid={Boolean(errors.recurrenceDays)}
                  >
                    {[
                      ["mon", "Segunda-feira"],
                      ["tue", "Terça-feira"],
                      ["wed", "Quarta-feira"],
                      ["thu", "Quinta-feira"],
                      ["fri", "Sexta-feira"],
                      ["sat", "Sábado"],
                      ["sun", "Domingo"],
                    ].map(([value, label]) => (
                      <label key={value} className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={form.recurrenceDays.includes(value)}
                          onChange={(event) =>
                            update({
                              recurrenceDays: event.target.checked
                                ? [...form.recurrenceDays, value]
                                : form.recurrenceDays.filter((day) => day !== value),
                            })
                          }
                          className="h-4 w-4 accent-primary"
                        />
                        {label}
                      </label>
                    ))}
                  </div>
                ) : (
                  <NumberInput
                    min="1"
                    max="31"
                    value={form.recurrenceDays[0] ?? ""}
                    onChange={(event) =>
                      update({ recurrenceDays: event.target.value ? [event.target.value] : [] })
                    }
                    placeholder="Ex.: 15"
                    className="max-w-40"
                  />
                )}
              </div>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <Field label="Limite da recorrência (opcional)" hint="Quantidade máxima de envios.">
                  <NumberInput
                    min="1"
                    value={form.recurrenceLimit}
                    onChange={(event) => update({ recurrenceLimit: event.target.value })}
                    placeholder="Quantidade de envios"
                  />
                </Field>
                <Field label="Enviar até" hint="Deixe em branco para não limitar a data.">
                  <Input
                    type="date"
                    value={form.recurrenceUntil}
                    onChange={(event) => update({ recurrenceUntil: event.target.value })}
                  />
                </Field>
              </div>
            </>
          )}
        </section>
        <section className="rounded-lg border border-border p-4">
          <h3 className="mb-3 text-sm font-semibold">Entrega / Execução</h3>
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Instância">
              <Select
                value={form.connectionId}
                onChange={(e) => update({ connectionId: e.target.value })}
              >
                <option value="">Selecione</option>
                {selectableConnections(connections).map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Usuário responsável">
              <Select
                value={form.assignedMembershipId}
                onChange={(e) => update({ assignedMembershipId: e.target.value })}
              >
                <option value="">Fila</option>
                {(users.data ?? [])
                  .filter((entry: ApiUserMembership) => entry.status === "ACTIVE")
                  .map((entry: ApiUserMembership) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.user.name}
                    </option>
                  ))}
              </Select>
            </Field>
            <Field label="Departamento">
              <Select
                value={form.departmentId}
                onChange={(e) => update({ departmentId: e.target.value })}
              >
                <option value="">Selecione</option>
                {departments
                  .filter((entry) => entry.active)
                  .map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.name}
                    </option>
                  ))}
              </Select>
            </Field>
          </div>
        </section>
        <section className="rounded-lg border border-border p-4">
          <p className="mb-2 text-sm font-semibold">
            Atrixus <span className="font-normal text-muted-foreground">(opcional)</span>
          </p>
          <label className="flex min-h-20 cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-surface-1 px-4 text-sm text-muted-foreground hover:border-primary hover:text-primary">
            <Paperclip className="h-4 w-4" />
            {form.attachmentName ?? "Clique para anexar um arquivo"}
            <input
              type="file"
              className="hidden"
              onChange={(event) =>
                update({
                  attachmentName: event.target.files?.[0]?.name ?? null,
                  attachment: null,
                })
              }
            />
          </label>
        </section>
      </fieldset>
    </Modal>
  );
}
function blankSchedule(): Schedule {
  return {
    id: crypto.randomUUID(),
    identifier: "",
    type: "message",
    title: "",
    destination: "",
    scheduledAt: new Date().toISOString().slice(0, 16),
    recurrence: "once",
    delivery: false,
    status: "pending",
    connectionId: "",
    departmentId: "",
    content: "",
    recipientIds: [],
    recipients: [],
    recurrenceDays: [],
    recurrenceLimit: "",
    recurrenceUntil: "",
    assignedMembershipId: "",
    attachmentName: null,
    attachment: null,
  };
}
function readSchedules(): Schedule[] {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(value)
      ? value.map((item) => ({
          ...blankSchedule(),
          ...item,
          recipientIds: Array.isArray(item.recipientIds) ? item.recipientIds : [],
          recipients: Array.isArray(item.recipients) ? item.recipients : [],
          recurrenceDays: Array.isArray(item.recurrenceDays) ? item.recurrenceDays : [],
        }))
      : [];
  } catch {
    return [];
  }
}
