import { RecordActionGroup } from "@/components/trixus-library/record-action-group";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { loadSortedTablePage } from "@/components/trixus-library/sorted-table-page";
import { ColumnSortButton } from "@/components/trixus-library/column-sort";
import {
  columnSortAria,
  nextColumnSort,
  type ColumnSortState,
} from "@/components/trixus-library/column-sort-state";
import { PresentationToggleButton } from "@/components/trixus-library";
import { RecordCard, RecordCardSection, RecordCardFooter } from "@/components/trixus-library";
import { RefreshContent } from "@/components/refresh-button";
import { useManualRefresh } from "@/hooks/use-manual-refresh";
import { RecordActionsHeader } from "@/components/record-actions-header";
import { recordCountLabel } from "@/lib/record-count-label";
import { FilterGrid } from "@/components/filter-grid";
import { datesForOperationalPeriod } from "@/lib/operational-filters";
import { FilterPeriodDateFields } from "@/components/filter-period-date-fields";
import { taskFilterDateRange } from "@/lib/filter-date-ranges";
import type { OperationalPeriod } from "@/lib/trixus-api";
import { GridPaginationFooter } from "@/components/grid-pagination-footer";
import { ExportExcelButton } from "@/components/export-excel-button";
import { IndicatorCard } from "@/components/indicator-card";
import { DashboardDateInput } from "@/components/dashboard-filters";
import { ClearFiltersButton } from "@/components/clear-filters-button";
import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Eye,
  Copy,
  Pencil,
  Trash2,
  UserRound,
  MoreVertical,
  CalendarClock,
  CheckCircle2,
  Clock,
  LayoutGrid,
  List,
  PauseCircle,
  Play,
  Plus,
} from "lucide-react";
import { toast } from "sonner";
import { Alert, Button, Card, Field, Select, SearchInput } from "@/components/ui-kit";
import { Modal, ConfirmDialog } from "@/components/modal";
import { DashboardComponentRenderer } from "@/components/dashboard-component-renderer";
import { usePresentedSession as useSession } from "@/lib/unified-session-runtime";
import {
  taskManagementApi,
  taskDayBoundary,
  taskLocalDateTime,
  type ManagedTask,
  type TaskListFilters,
} from "@/lib/task-management";
import { TaskWizard } from "./task-wizard";
import { TaskCalendar } from "./task-calendar";
import { TaskHistory } from "./task-history";
import { TaskSettingsPanel } from "./task-settings-panel";
import { TaskError, TaskPriority, TaskStatus } from "./task-ui";
import {
  taskDate,
  taskFrequencyLabels,
  taskPriorityLabels,
  taskStatusLabels,
  taskTypeLabels,
  taskChannelLabels,
} from "./task-labels";
function audienceLabel(task: ManagedTask) {
  return task.audience.mode === "filters"
    ? "Seleção por filtros"
    : task.audience.contactIds.length || task.audience.groupIds.length
      ? `${task.audience.contactIds.length} contato(s), ${task.audience.groupIds.length} grupo(s)`
      : task.assignedName || "Responsável";
}
function channelsLabel(task: ManagedTask) {
  return (
    Object.entries(task.channels)
      .filter(([, value]) => (typeof value === "boolean" ? value : value.enabled))
      .map(([key]) => taskChannelLabels[key])
      .join(", ") || "—"
  );
}
type View = "dashboard" | "tasks" | "calendar" | "history" | "settings";
type Editor = {
  authorizationScope: string;
  task?: ManagedTask;
  readOnly?: boolean;
  duplicate?: boolean;
};
const views: Array<[View, string]> = [
  ["dashboard", "Dashboard"],
  ["tasks", "Tarefas"],
  ["calendar", "Calendário"],
  ["history", "Histórico"],
  ["settings", "Configurações"],
];

export function TaskManagementPage({
  initialTaskId,
  onTaskLocated,
  headerActions,
  notificationsOnly = false,
}: {
  initialTaskId?: string;
  onTaskLocated?: () => void;
  headerActions?: React.ReactNode;
  notificationsOnly?: boolean;
}) {
  const user = useSession((state) => state.user);
  const tenantId = user?.empresaId;
  const permissions = user?.permissions ?? [];
  const canRead = permissions.includes("schedules.read"),
    canCreate = permissions.includes("schedules.create"),
    canUpdate = permissions.includes("schedules.update"),
    canDelete = permissions.includes("schedules.delete"),
    canSend = permissions.includes("messages.send");
  const authorizationScope = `${user?.id}:${user?.roleId}:${user?.roleKey}:${user?.role}:${[...permissions].sort().join(",")}`;
  const qc = useQueryClient();
  const base = React.useMemo(
    () => ["trixus", "task-management", tenantId, authorizationScope],
    [tenantId, authorizationScope],
  );
  const capabilities = useQuery({
    queryKey: ["trixus", "task-management", "capabilities", tenantId],
    queryFn: taskManagementApi.capabilities,
    enabled: canRead,
  });
  const enabled = canRead && capabilities.data?.enabled === true;
  const [view, setView] = React.useState<View>(
    initialTaskId || notificationsOnly ? "tasks" : "dashboard",
  );
  const [editorBusy, setEditorBusy] = React.useState(false);
  const [editor, setEditor] = React.useState<Editor | null>(null);
  const [removing, setRemoving] = React.useState<ManagedTask | null>(null);
  const [period, setPeriod] = React.useState<OperationalPeriod>("today");
  const [filters, setFilters] = React.useState<TaskListFilters>(() => {
    const dates = datesForOperationalPeriod("today");
    return {
      page: 1,
      pageSize: 25,
      ...taskFilterDateRange(dates.start, dates.end, "America/Sao_Paulo"),
    };
  });
  const [columnSort, setColumnSort] = React.useState<ColumnSortState>(null);
  const [cards, setCards] = React.useState(false);
  const options = useQuery({
    queryKey: [...base, "options"],
    queryFn: taskManagementApi.options,
    enabled,
  });
  const fields = useQuery({
    queryKey: [...base, "fields"],
    queryFn: taskManagementApi.filterFields,
    enabled,
  });
  const settings = useQuery({
    queryKey: [...base, "settings"],
    queryFn: taskManagementApi.settings,
    enabled,
  });
  const smtp = useQuery({ queryKey: [...base, "smtp"], queryFn: taskManagementApi.smtp, enabled });
  const summary = useQuery({
    queryKey: [...base, "summary", filters],
    queryFn: () => taskManagementApi.summary({ ...filters, page: undefined, pageSize: undefined }),
    refetchInterval: 30_000,
    enabled,
  });
  const list = useQuery({
    queryKey: [...base, "list", filters, columnSort],
    queryFn: () =>
      loadSortedTablePage(
        (page, pageSize) => taskManagementApi.list({ ...filters, page, pageSize }),
        filters.page ?? 1,
        filters.pageSize ?? 25,
        columnSort,
        (task, field) => {
          switch (field) {
            case "Título":
              return task.title;
            case "Tipo":
              return taskTypeLabels[task.type];
            case "Destinatário":
              return audienceLabel(task);
            case "Canal":
              return channelsLabel(task);
            case "Responsável":
              return task.assignedName || "—";
            case "Prioridade":
              return taskPriorityLabels[task.priority];
            case "Situação":
              return taskStatusLabels[task.status];
            case "Periodicidade":
              return taskFrequencyLabels[task.recurrence.frequency];
            case "Próxima execução":
              return task.nextDueAt ? Date.parse(task.nextDueAt) : 0;
            case "Vínculos":
              return task.audience.mode === "filters"
                ? "Por filtros"
                : `${task.audience.contactIds.length} contato(s), ${task.audience.groupIds.length} grupo(s)`;
            default:
              return "";
          }
        },
      ),
    enabled: enabled && view === "tasks",
    refetchInterval: 30_000,
  });
  React.useEffect(() => {
    const last = Math.max(1, list.data?.totalPages ?? 1);
    if (list.data && (filters.page ?? 1) > last)
      setFilters((current) => ({ ...current, page: last }));
  }, [list.data, filters.page]);
  const manualRefresh = useManualRefresh();
  const refresh = () => qc.invalidateQueries({ queryKey: base });
  const requests = React.useRef(0);
  const scope = React.useRef(`${tenantId}:${authorizationScope}`);
  if (scope.current !== `${tenantId}:${authorizationScope}`) {
    scope.current = `${tenantId}:${authorizationScope}`;
    requests.current += 1;
  }
  React.useEffect(
    () => () => {
      requests.current += 1;
    },
    [],
  );
  const detail = useMutation({ mutationFn: (id: string) => taskManagementApi.get(id) });
  const openDetail = React.useCallback(
    (id: string, readOnly = true, onLocated?: () => void) => {
      const request = ++requests.current;
      void detail
        .mutateAsync(id)
        .then((task) => {
          if (request === requests.current && task.tenantId === tenantId) {
            setEditor({ task, readOnly, authorizationScope });
            onLocated?.();
          }
        })
        .catch(() => {
          if (request === requests.current) onLocated?.();
        });
    },
    [detail, tenantId, authorizationScope],
  );
  React.useEffect(() => {
    setEditor(null);
    setRemoving(null);
    const dates = datesForOperationalPeriod("today");
    setFilters({
      page: 1,
      pageSize: 25,
      ...taskFilterDateRange(dates.start, dates.end, "America/Sao_Paulo"),
    });
    setPeriod("today");
  }, [tenantId, authorizationScope]);
  const initialOpened = React.useRef("");
  React.useEffect(() => {
    if (!initialTaskId) initialOpened.current = "";
    if (enabled && initialTaskId && initialOpened.current !== `${tenantId}:${initialTaskId}`) {
      initialOpened.current = `${tenantId}:${initialTaskId}`;
      openDetail(initialTaskId, true, onTaskLocated);
    }
  }, [enabled, initialTaskId, openDetail, tenantId, onTaskLocated]);
  const action = useMutation({
    mutationFn: async ({
      task,
      kind,
    }: {
      task: ManagedTask;
      kind: "pause" | "resume" | "complete" | "remove";
    }) => {
      if (kind === "complete") {
        if (!task.nextOccurrenceId) throw Error("Não há ocorrência disponível para concluir.");
        return taskManagementApi.complete(task.nextOccurrenceId);
      }
      if (kind === "remove") return taskManagementApi.remove(task.id);
      return kind === "pause"
        ? taskManagementApi.pause(task.id)
        : taskManagementApi.resume(task.id);
    },
    onSuccess: () => {
      setRemoving(null);
      refresh();
      toast.success("Agendamento atualizado.");
    },
  });
  const setFilter = (patch: Partial<TaskListFilters>) =>
    setFilters((current) => ({ ...current, ...patch, page: patch.page ?? 1 }));
  const timezone = settings.data?.timezone || options.data?.timezone || "America/Sao_Paulo";
  React.useEffect(() => {
    if (period !== "custom") {
      const dates = datesForOperationalPeriod(period);
      setFilters((current) => ({
        ...current,
        ...taskFilterDateRange(dates.start, dates.end, timezone),
      }));
    }
  }, [period, timezone, notificationsOnly]);
  const ready = options.data && fields.data && settings.data && smtp.data;
  const rows = list.data?.items ?? [];
  const hasFilters =
    period !== "today" ||
    Object.entries(filters).some(
      ([key, value]) =>
        key !== "page" &&
        key !== "pageSize" &&
        key !== "start" &&
        key !== "end" &&
        value !== undefined &&
        value !== "",
    );
  const pagination =
    !list.isLoading && !list.isError && rows.length > 0 && list.data ? (
      <GridPaginationFooter
        visible={rows.length}
        total={list.data.total}
        page={filters.page ?? 1}
        totalPages={list.data.totalPages}
        pageSize={filters.pageSize ?? 25}
        onPage={(page) => setFilter({ page })}
        onPageSize={(pageSize) => setFilter({ pageSize })}
        ariaLabelPrefix="tarefas"
      />
    ) : null;
  const rowActions = (task: ManagedTask) => {
    const standard = [
      { label: "Visualizar", Icon: Eye, show: true, run: () => openDetail(task.id) },
      {
        label: "Duplicar",
        Icon: Copy,
        show: canCreate,
        run: () => setEditor({ task, duplicate: true, authorizationScope }),
      },
      { label: "Editar", Icon: Pencil, show: canUpdate, run: () => openDetail(task.id, false) },
      { label: "Excluir", Icon: Trash2, show: canDelete, run: () => setRemoving(task) },
    ];
    if (notificationsOnly)
      return (
        <div data-record-actions className="flex justify-end gap-2">
          <RecordActionGroup>
            <Button
              variant="secondary"
              size="icon"
              title="Visualizar"
              aria-label={`Visualizar ${task.title}`}
              onClick={() => openDetail(task.id)}
            >
              <Eye className="h-4 w-4" />
            </Button>
            {canUpdate && (
              <Button
                variant="secondary"
                size="icon"
                title="Editar"
                aria-label={`Editar ${task.title}`}
                onClick={() => openDetail(task.id, false)}
              >
                <Pencil className="h-4 w-4" />
              </Button>
            )}
            {canUpdate && (
              <Button
                variant="secondary"
                size="icon"
                title={task.status === "paused" ? "Retomar" : "Pausar"}
                aria-label={`${task.status === "paused" ? "Retomar" : "Pausar"} ${task.title}`}
                disabled={
                  action.isPending ||
                  task.status === "completed" ||
                  (task.status === "paused" &&
                    (task.channels.whatsapp.enabled || task.channels.email.enabled) &&
                    !canSend)
                }
                onClick={() =>
                  action.mutate({ task, kind: task.status === "paused" ? "resume" : "pause" })
                }
              >
                {task.status === "paused" ? (
                  <Play className="h-4 w-4" />
                ) : (
                  <PauseCircle className="h-4 w-4" />
                )}
              </Button>
            )}
            {(canCreate || canDelete) && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="secondary"
                    size="icon"
                    aria-label={`Mais ações de ${task.title}`}
                  >
                    <MoreVertical className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {canCreate && (
                    <DropdownMenuItem
                      onSelect={() => setEditor({ task, duplicate: true, authorizationScope })}
                    >
                      Duplicar
                    </DropdownMenuItem>
                  )}
                  {canDelete && (
                    <DropdownMenuItem onSelect={() => setRemoving(task)}>Excluir</DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </RecordActionGroup>
        </div>
      );
    return (
      <div data-record-actions className="flex flex-wrap justify-end gap-2">
        <RecordActionGroup>
          {standard
            .filter((x) => x.show)
            .map(({ label, Icon, run }) => (
              <Button
                key={label}
                variant="secondary"
                size="icon"
                className="record-action-button"
                title={label}
                aria-label={`${label} ${task.title}`}
                onClick={run}
              >
                <Icon className="h-4 w-4" />
                <span className="sr-only">{label}</span>
              </Button>
            ))}
          {canUpdate && (
            <>
              {task.status !== "completed" &&
                !(
                  task.status === "paused" &&
                  (task.channels.whatsapp.enabled || task.channels.email.enabled) &&
                  !canSend
                ) && (
                  <Button
                    size="sm"
                    disabled={action.isPending}
                    onClick={() =>
                      action.mutate({ task, kind: task.status === "paused" ? "resume" : "pause" })
                    }
                  >
                    {task.status === "paused" ? "Retomar" : "Pausar"}
                  </Button>
                )}
              {!notificationsOnly && task.nextOccurrenceId && (
                <Button
                  size="sm"
                  disabled={action.isPending}
                  onClick={() => action.mutate({ task, kind: "complete" })}
                >
                  Concluir ocorrência
                </Button>
              )}
            </>
          )}
        </RecordActionGroup>
      </div>
    );
  };
  if (!canRead)
    return (
      <Alert tone="destructive" title="Acesso não permitido">
        Seu perfil não permite consultar agendamentos.
      </Alert>
    );
  if (capabilities.isLoading)
    return <p className="text-sm text-muted-foreground">Verificando disponibilidade...</p>;
  if (capabilities.error) return <TaskError error={capabilities.error} />;
  if (!enabled)
    return (
      <Alert tone="info" title="Agendamentos aguardando ativação">
        A funcionalidade ainda não está habilitada neste ambiente. Os agendamentos existentes
        permanecem preservados.
      </Alert>
    );
  const editorContent =
    editor && editor.authorizationScope === authorizationScope && ready ? (
      <TaskWizard
        key={`${editor.task?.id ?? "new"}:${editor.readOnly}:${editor.duplicate}`}
        embedded={notificationsOnly}
        onBusyChange={setEditorBusy}
        initial={editor.task}
        readOnly={editor.readOnly}
        duplicate={editor.duplicate}
        options={options.data!}
        fields={fields.data!}
        smtp={smtp.data!}
        settings={settings.data!}
        capabilities={capabilities.data!}
        canSend={canSend}
        onClose={() => setEditor(null)}
        onSaved={() => {
          if (scope.current !== `${tenantId}:${authorizationScope}`) return;
          setEditor(null);
          refresh();
          toast.success("Agendamento salvo.");
        }}
      />
    ) : null;
  if (editorContent && !notificationsOnly) return editorContent;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">Agendamentos</h2>
          <p data-screen-subtitle="count" className="text-sm text-muted-foreground">
            {recordCountLabel((view === "tasks" ? list.data?.total : summary.data?.total) ?? 0)}
          </p>
        </div>
        <div
          data-schedule-header-actions
          data-section-header-actions
          className="flex w-full flex-nowrap items-center justify-end gap-1 sm:w-auto sm:gap-2"
        >
          {headerActions}
          {notificationsOnly && (
            <Button
              size="sm"
              variant="primary"
              aria-label={view === "calendar" ? "Visão lista" : "Visão calendário"}
              title={view === "calendar" ? "Visão lista" : "Visão calendário"}
              onClick={() => setView(view === "calendar" ? "tasks" : "calendar")}
            >
              <CalendarClock className="h-4 w-4" />
            </Button>
          )}
          {canCreate && (
            <Button
              variant="primary"
              size="sm"
              disabled={!ready}
              onClick={() => setEditor({ authorizationScope })}
            >
              <Plus className="mr-1 h-4 w-4" />
              Novo agendamento
            </Button>
          )}
        </div>
      </div>
      {!notificationsOnly && (
        <nav
          data-schedule-view-tabs
          className="flex flex-nowrap gap-1 overflow-x-auto border-b border-border pb-3"
          aria-label="Visões de Agendamentos"
        >
          {views
            .filter(
              ([value]) =>
                (value !== "settings" || permissions.includes("chat.configure")) &&
                (!notificationsOnly || value === "history" || value === "settings"),
            )
            .map(([value, label]) => (
              <Button
                key={value}
                size="sm"
                className="shrink-0"
                variant={view === value ? "primary" : "ghost"}
                aria-current={view === value ? "page" : undefined}
                onClick={() => setView(value)}
              >
                {label}
              </Button>
            ))}
        </nav>
      )}

      <TaskError
        error={
          options.error ||
          fields.error ||
          settings.error ||
          smtp.error ||
          summary.error ||
          list.error ||
          detail.error ||
          action.error
        }
      />
      {detail.isPending && (
        <p className="text-sm text-muted-foreground">Carregando agendamento...</p>
      )}
      {(view === "dashboard" || view === "tasks") && (
        <>
          <Card className="min-w-0 p-4">
            <FilterGrid
              aria-label="Filtros dos agendamentos"
              className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4 [&>label]:min-w-0 [&>label>span]:mb-1"
            >
              <Field label="Busca">
                <SearchInput
                  ariaLabel="Busca de agendamentos"
                  placeholder="Buscar título ou descrição..."
                  value={filters.search ?? ""}
                  onChange={(search) => setFilter({ search })}
                />
              </Field>
              <Field label="Responsável">
                <Select
                  value={filters.assignedMembershipId ?? ""}
                  onChange={(event) => setFilter({ assignedMembershipId: event.target.value })}
                >
                  <option value="">Todos</option>
                  {options.data?.memberships.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Situação">
                <Select
                  value={filters.status ?? ""}
                  onChange={(event) => setFilter({ status: event.target.value })}
                >
                  <option value="">Todas</option>
                  {["active", "paused", "completed"].map((value) => (
                    <option key={value} value={value}>
                      {taskStatusLabels[value]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Prioridade">
                <Select
                  value={filters.priority ?? ""}
                  onChange={(event) => setFilter({ priority: event.target.value })}
                >
                  <option value="">Todas</option>
                  {Object.entries(taskPriorityLabels).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Tipo">
                <Select
                  aria-label="Tipo"
                  value={filters.type ?? ""}
                  onChange={(event) => setFilter({ type: event.target.value })}
                >
                  <option value="">Todos</option>
                  {Object.entries(taskTypeLabels).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </Select>
              </Field>
              <FilterPeriodDateFields
                period={period}
                start={filters.start ? taskLocalDateTime(filters.start, timezone).slice(0, 10) : ""}
                end={filters.end ? taskLocalDateTime(filters.end, timezone).slice(0, 10) : ""}
                onChange={(value) => {
                  setPeriod(value.period);
                  setFilter(taskFilterDateRange(value.start, value.end, timezone));
                }}
              />
              {hasFilters && (
                <div className="flex items-end">
                  <ClearFiltersButton
                    onClick={() => {
                      const dates = datesForOperationalPeriod("today");
                      setFilters({
                        page: 1,
                        pageSize: filters.pageSize ?? 25,
                        ...taskFilterDateRange(dates.start, dates.end, timezone),
                      });
                      setPeriod("today");
                    }}
                  />
                </div>
              )}
            </FilterGrid>
          </Card>
          <RefreshContent refreshing={manualRefresh.refreshing}>
            {summary.data && (
              <div
                data-card-grid
                aria-label="Indicadores dos agendamentos"
                className="grid min-w-0 grid-flow-col auto-cols-[minmax(140px,1fr)] gap-3 overflow-x-auto pb-1"
              >
                {(view === "tasks"
                  ? [
                      ["Ativos", summary.data.active, Play, "bg-success/5"],
                      ["Hoje", summary.data.today, CalendarClock, "bg-info/5"],
                      ["Pausados", summary.data.paused, PauseCircle, "bg-warning/5"],
                      ["Concluídos", summary.data.completed, CheckCircle2, "bg-primary/5"],
                    ]
                  : [
                      ["Total", summary.data.total, CalendarClock, "bg-primary/5"],
                      ["Pendentes", summary.data.pending, Clock, "bg-warning/5"],
                      ["Em andamento", summary.data.inProgress, Play, "bg-info/5"],
                      ["Atrasadas", summary.data.overdue, Clock, "bg-destructive/5"],
                      ["Concluídas", summary.data.completed, CheckCircle2, "bg-success/5"],
                      ["Recorrentes", summary.data.recurring, CalendarClock, "bg-primary/5"],
                    ]
                ).map(([label, value, Icon, color]) => {
                  const Component = Icon as React.ComponentType<{ className?: string }>;
                  return (
                    <IndicatorCard
                      key={String(label)}
                      label={String(label)}
                      value={typeof value === "number" ? value : "—"}
                      icon={<Component />}
                      className={String(color)}
                      iconClassName="bg-surface-2 text-muted-foreground"
                    />
                  );
                })}
              </div>
            )}
          </RefreshContent>
        </>
      )}
      {view === "dashboard" && summary.data && (
        <RefreshContent refreshing={manualRefresh.refreshing}>
          <div className="grid gap-3 lg:grid-cols-2">
            <DashboardComponentRenderer
              title="Tarefas por situação"
              visualization="columns"
              columns={1}
              valueMode="count"
              data={summary.data.byStatus.map((item) => ({
                nome: taskStatusLabels[item.name] ?? item.name,
                total: item.total,
              }))}
            />
            <DashboardComponentRenderer
              title="Tarefas por prioridade"
              visualization="bars"
              columns={1}
              valueMode="count"
              data={summary.data.byPriority.map((item) => ({
                nome: taskPriorityLabels[item.name] ?? item.name,
                total: item.total,
              }))}
            />
          </div>
          <div className="grid gap-3 lg:grid-cols-2">
            {(
              [
                ["Próximas tarefas", summary.data.upcoming],
                ["Tarefas atrasadas", summary.data.overdueTasks],
              ] as const
            ).map(([title, tasks]) => (
              <Card key={title}>
                <h3 className="mb-3 font-semibold">{title}</h3>
                <ul className="divide-y divide-border">
                  {tasks.map((task) => (
                    <li
                      key={task.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-3"
                    >
                      <button className="text-left" onClick={() => openDetail(task.id)}>
                        <span className="block text-sm font-medium">{task.title}</span>
                        <span className="text-xs text-muted-foreground">
                          {taskDate(task.nextDueAt, task.recurrence.timezone)}
                        </span>
                      </button>
                      <TaskPriority value={task.priority} />
                    </li>
                  ))}
                </ul>
                {!tasks.length && (
                  <p className="text-sm text-muted-foreground">Nenhuma tarefa neste grupo.</p>
                )}
              </Card>
            ))}
          </div>
        </RefreshContent>
      )}
      {view === "tasks" && (
        <RefreshContent refreshing={manualRefresh.refreshing}>
          <div data-listing-toolbar className="flex justify-end gap-1">
            <ExportExcelButton
              fileName="tarefas"
              headers={[
                "Título",
                "Tipo",
                "Responsável",
                "Prioridade",
                "Situação",
                "Próxima execução",
              ]}
              rows={rows.map((row) => [
                row.title,
                taskTypeLabels[row.type],
                row.assignedName ?? "—",
                taskPriorityLabels[row.priority],
                taskStatusLabels[row.status],
                taskDate(row.nextDueAt, row.recurrence.timezone),
              ])}
              disabled={list.isFetching || list.isError}
            />
            <PresentationToggleButton
              mode="cards"
              data-presentation-toggle
              size="icon"
              aria-label="Visualizar em cards"
              title="Cards"
              aria-pressed={cards}
              variant={cards ? "primary" : "secondary"}
              onClick={() => setCards(true)}
            />
            <PresentationToggleButton
              mode="list"
              data-presentation-toggle
              size="icon"
              aria-label="Visualizar em lista"
              title="Lista"
              aria-pressed={!cards}
              variant={!cards ? "primary" : "secondary"}
              onClick={() => setCards(false)}
            />
          </div>
          {list.isLoading ? (
            <Card className="p-8 text-center text-sm text-muted-foreground">
              Carregando agendamentos...
            </Card>
          ) : list.isError ? (
            <Card>
              <p role="alert">Não foi possível carregar os agendamentos.</p>
              <Button variant="secondary" onClick={() => void list.refetch()}>
                Tentar novamente
              </Button>
            </Card>
          ) : !rows.length ? (
            <Card className="grid min-h-48 place-content-center text-center">
              <CalendarClock className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
              <h3 className="font-semibold">Nenhum agendamento encontrado.</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                Ajuste os filtros ou cadastre um agendamento.
              </p>
            </Card>
          ) : cards ? (
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
              {rows.map((task) => (
                <RecordCard
                  key={task.id}
                  padding={false}
                  className="flex min-w-0 flex-col overflow-hidden"
                >
                  <RecordCardSection className="p-4">
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="min-w-0 break-words font-semibold">{task.title}</h3>
                      <TaskStatus value={task.status} />
                    </div>
                    <div className="my-3 flex flex-wrap gap-2">
                      <TaskPriority value={task.priority} />
                    </div>
                    <p className="flex items-center gap-2 text-sm text-muted-foreground">
                      <UserRound className="h-4 w-4 shrink-0" />
                      {task.assignedName ||
                        options.data?.memberships.find(
                          (item) => item.id === task.assignedMembershipId,
                        )?.name ||
                        "—"}
                    </p>
                    <p className="my-2 text-xs text-muted-foreground">
                      {taskDate(task.nextDueAt, task.recurrence.timezone)}
                      {" ·"} {taskFrequencyLabels[task.recurrence.frequency]}
                    </p>
                  </RecordCardSection>
                  <RecordCardFooter className="mx-4 mt-auto border-t border-border py-2">
                    {rowActions(task)}
                  </RecordCardFooter>
                </RecordCard>
              ))}
            </div>
          ) : (
            <Card padding={false} className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1050px] text-left text-sm">
                  <thead className="border-b border-border bg-surface-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    <tr>
                      {(notificationsOnly
                        ? [
                            "Título",
                            "Tipo",
                            "Destinatário",
                            "Responsável",
                            "Canal",
                            "Próxima execução",
                            "Periodicidade",
                            "Situação",
                            "Ações",
                          ]
                        : [
                            "Título",
                            "Responsável",
                            "Prioridade",
                            "Situação",
                            "Periodicidade",
                            "Próxima execução",
                            "Vínculos",
                            "Ações",
                          ]
                      ).map((label) => (
                        <RecordActionsHeader
                          key={label}
                          className={`px-4 py-3 ${label === "Ações" ? "text-center" : ""}`}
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
                                setFilter({ page: 1 });
                              }}
                            />
                          )}
                        </RecordActionsHeader>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((task) => (
                      <tr
                        key={task.id}
                        className="border-t border-border transition hover:bg-muted/40"
                      >
                        <td className="p-3">
                          <span className="block font-medium">{task.title}</span>
                          <span className="text-xs text-muted-foreground">
                            {taskTypeLabels[task.type]}
                          </span>
                        </td>
                        {notificationsOnly ? (
                          <>
                            <td className="p-3">{taskTypeLabels[task.type]}</td>
                            <td className="p-3">{audienceLabel(task)}</td>
                            <td className="p-3">{task.assignedName || "—"}</td>
                            <td className="p-3">{channelsLabel(task)}</td>
                            <td className="p-3">
                              {taskDate(task.nextDueAt, task.recurrence.timezone)}
                            </td>
                            <td className="p-3">
                              {taskFrequencyLabels[task.recurrence.frequency]}
                            </td>
                            <td className="p-3">
                              <TaskStatus value={task.status} />
                            </td>
                          </>
                        ) : (
                          <>
                            {"                        "}
                            <td className="p-3">{task.assignedName || "—"}</td>
                            <td className="p-3">
                              <TaskPriority value={task.priority} />
                            </td>
                            <td className="p-3">
                              <TaskStatus value={task.status} />
                            </td>
                            <td className="p-3">
                              {taskFrequencyLabels[task.recurrence.frequency]}
                            </td>
                            <td className="p-3">
                              {taskDate(task.nextDueAt, task.recurrence.timezone)}
                            </td>
                            <td className="p-3">
                              {task.audience.mode === "filters"
                                ? "Por filtros"
                                : `${task.audience.contactIds.length} contato(s), ${task.audience.groupIds.length} grupo(s)`}
                            </td>
                          </>
                        )}
                        <td className="p-3">{rowActions(task)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {pagination}
            </Card>
          )}
          {cards && pagination && (
            <Card padding={false} className="mt-3 overflow-hidden">
              {pagination}
            </Card>
          )}
        </RefreshContent>
      )}
      <RefreshContent refreshing={manualRefresh.refreshing}>
        {view === "calendar" && (
          <TaskCalendar
            notificationsOnly={notificationsOnly}
            key={`${tenantId}:${authorizationScope}`}
            memberships={options.data?.memberships ?? []}
            timezone={timezone}
            onView={openDetail}
            canUpdate={canUpdate}
            tenantId={tenantId}
            authorizationScope={authorizationScope}
          />
        )}
        {view === "history" && (
          <TaskHistory
            key={`${tenantId}:${authorizationScope}`}
            memberships={options.data?.memberships ?? []}
            timezone={timezone}
            tenantId={tenantId}
            authorizationScope={authorizationScope}
            onView={openDetail}
          />
        )}
        {view === "settings" &&
          permissions.includes("chat.configure") &&
          settings.data &&
          smtp.data && (
            <TaskSettingsPanel
              key={`${tenantId}:${authorizationScope}`}
              settings={settings.data}
              smtp={smtp.data}
              capabilities={capabilities.data!}
              canUpdate={permissions.includes("chat.configure")}
              canSend={permissions.includes("chat.configure")}
              onChanged={refresh}
            />
          )}
      </RefreshContent>
      {notificationsOnly && editorContent && (
        <Modal
          open
          dismissible={!editorBusy}
          onClose={() => {
            if (!editorBusy) setEditor(null);
          }}
          title={
            editor?.readOnly
              ? "Visualizar agendamento"
              : editor?.task && !editor.duplicate
                ? "Editar agendamento"
                : "Novo agendamento"
          }
          size="xl"
          closeOnBackdrop={false}
          initialFocus='[aria-label="Título do agendamento"]'
        >
          {editorContent}
        </Modal>
      )}
      <ConfirmDialog
        open={!!removing}
        title="Excluir agendamento?"
        description={
          <>
            {"Arquivar "}
            <strong>{`"${removing?.title ?? ""}"`}</strong>? O histórico de execuções será
            preservado.
          </>
        }
        confirmLabel="Excluir"
        onClose={() => setRemoving(null)}
        onConfirm={() =>
          action.mutateAsync({ task: removing!, kind: "remove" }).then(() => undefined)
        }
      />
    </div>
  );
}
