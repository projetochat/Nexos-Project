import { RecordActionGroup } from "@/components/trixus-library/record-action-group";
import { loadSortedTablePage } from "@/components/trixus-library/sorted-table-page";
import { ColumnSortButton } from "@/components/trixus-library/column-sort";
import {
  columnSortAria,
  nextColumnSort,
  type ColumnSortState,
} from "@/components/trixus-library/column-sort-state";
import { PresentationToggleButton } from "@/components/trixus-library";
import { RecordCard } from "@/components/trixus-library";
import { Eye, LayoutGrid, List, History } from "lucide-react";
import { GridPaginationFooter } from "@/components/grid-pagination-footer";
import { RecordActionsHeader } from "@/components/record-actions-header";
import { FilterGrid } from "@/components/filter-grid";
import { datesForOperationalPeriod } from "@/lib/operational-filters";
import { FilterPeriodDateFields } from "@/components/filter-period-date-fields";
import type { OperationalPeriod } from "@/lib/trixus-api";
import { DashboardDateInput } from "@/components/dashboard-filters";
import { ClearFiltersButton } from "@/components/clear-filters-button";
import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, Card, EmptyState, Field, Select, SearchInput } from "@/components/ui-kit";
import { taskManagementApi, taskDayBoundary, type TaskOccurrence } from "@/lib/task-management";
import { TaskError, TaskStatus, TaskDeliveryFailure } from "./task-ui";
import { taskDate, taskStatusLabels, taskChannelLabels } from "./task-labels";
export function TaskHistory({
  tenantId,
  authorizationScope,
  memberships,
  timezone,
  onView,
}: {
  tenantId?: string;
  authorizationScope?: string;
  memberships: Array<{ id: string; name: string }>;
  timezone: string;
  onView: (id: string) => void;
}) {
  const [columnSort, setColumnSort] = React.useState<ColumnSortState>(null);
  const [presentation, setPresentation] = React.useState<"list" | "cards">("list");
  const [search, setSearch] = React.useState("");
  const [assignedMembershipId, setAssignedMembershipId] = React.useState("");
  const [channel, setChannel] = React.useState("");
  const [status, setStatus] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(25);
  const [period, setPeriod] = React.useState<OperationalPeriod>("today");
  const [start, setStart] = React.useState(() => datesForOperationalPeriod("today").start);
  const [end, setEnd] = React.useState(() => datesForOperationalPeriod("today").end);
  const [selected, setSelected] = React.useState<TaskOccurrence | null>(null);
  const history = useQuery({
    queryKey: [
      "trixus",
      "task-management",
      tenantId,
      authorizationScope,
      "history",
      { status, page, pageSize, start, end, search, assignedMembershipId, channel, columnSort },
    ],
    refetchInterval: 30_000,
    queryFn: () =>
      loadSortedTablePage(
        (requestPage, requestSize) =>
          taskManagementApi.history({
            status: status || undefined,
            search: search || undefined,
            assignedMembershipId: assignedMembershipId || undefined,
            channel: (channel as "popup" | "bell" | "whatsapp" | "email") || undefined,
            page: requestPage,
            pageSize: requestSize,
            start: start ? taskDayBoundary(start, timezone) : undefined,
            end: end
              ? new Date(
                  Date.parse(
                    taskDayBoundary(
                      new Date(Date.parse(`${end}T12:00:00Z`) + 86400000)
                        .toISOString()
                        .slice(0, 10),
                      timezone,
                    ),
                  ) - 1,
                ).toISOString()
              : undefined,
          }),
        page,
        pageSize,
        columnSort,
        (item, field) => {
          switch (field) {
            case "Agendamento":
              return item.taskTitle;
            case "Data e hora":
              return Date.parse(item.dueAt);
            case "Situação":
              return taskStatusLabels[item.status];
            case "Canais":
              return (
                [
                  ...new Set(
                    item.deliveries.map((delivery) => taskChannelLabels[delivery.channel]),
                  ),
                ].join(", ") || "—"
              );
            default:
              return "";
          }
        },
      ),
  });
  React.useEffect(() => {
    if (history.data && page > Math.max(1, history.data.totalPages))
      setPage(Math.max(1, history.data.totalPages));
  }, [history.data, page]);
  return (
    <div className="space-y-3">
      <Card>
        <FilterGrid className="grid min-w-0 grid-cols-2 gap-3 [&>label]:min-w-0 [&>label>span]:mb-1 lg:grid-cols-[minmax(180px,1.5fr)_minmax(128px,1fr)_minmax(112px,1fr)_minmax(160px,1fr)_repeat(3,minmax(132px,1fr))_auto] lg:overflow-x-auto lg:pb-1">
          <Field label="Busca">
            <SearchInput
              ariaLabel="Buscar execuções"
              value={search}
              placeholder="Título ou destinatário..."
              onChange={(value) => {
                setSearch(value);
                setPage(1);
              }}
            />
          </Field>
          <Field label="Responsável">
            <Select
              value={assignedMembershipId}
              onChange={(event) => {
                setAssignedMembershipId(event.target.value);
                setPage(1);
              }}
            >
              <option value="">Todos</option>
              {memberships.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Canal">
            <Select
              value={channel}
              onChange={(event) => {
                setChannel(event.target.value);
                setPage(1);
              }}
            >
              <option value="">Todos</option>
              {[
                ["popup", "Popup interno"],
                ["bell", "Sino do TRIXUS"],
                ["whatsapp", "WhatsApp"],
                ["email", "E-mail"],
              ].map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Situação da execução">
            <Select
              value={status}
              onChange={(event) => {
                setStatus(event.target.value);
                setPage(1);
              }}
            >
              <option value="">Todas</option>
              {["pending", "processing", "completed", "failed", "cancelled"].map((value) => (
                <option key={value} value={value}>
                  {taskStatusLabels[value]}
                </option>
              ))}
            </Select>
          </Field>
          <FilterPeriodDateFields
            period={period}
            start={start}
            end={end}
            onChange={(value) => {
              setPeriod(value.period);
              setStart(value.start);
              setEnd(value.end);
              setPage(1);
            }}
          />
          {(search.trim() || assignedMembershipId || channel || status || period !== "today") && (
            <div className="flex items-end">
              <ClearFiltersButton
                onClick={() => {
                  setSearch("");
                  setAssignedMembershipId("");
                  setChannel("");
                  setStatus("");
                  setStart(datesForOperationalPeriod("today").start);
                  setEnd(datesForOperationalPeriod("today").end);
                  setPeriod("today");
                  setPage(1);
                }}
              />
            </div>
          )}
        </FilterGrid>
      </Card>
      <TaskError error={history.error} />
      <div className="hidden justify-end gap-2 md:flex">
        <PresentationToggleButton
          mode="cards"
          variant={presentation === "cards" ? "primary" : "ghost"}
          size="icon"
          data-presentation-toggle
          aria-label="Apresentar em cards"
          title="Cards"
          aria-pressed={presentation === "cards"}
          onClick={() => setPresentation("cards")}
        />
        <PresentationToggleButton
          mode="list"
          variant={presentation === "list" ? "primary" : "ghost"}
          size="icon"
          data-presentation-toggle
          aria-label="Apresentar em lista"
          title="Lista"
          aria-pressed={presentation === "list"}
          onClick={() => setPresentation("list")}
        />
      </div>
      <div
        className={`grid items-start gap-3 ${selected ? "xl:grid-cols-[minmax(0,1fr)_22rem]" : ""}`}
      >
        {history.isLoading ? (
          <Card>Carregando histórico...</Card>
        ) : history.data && !history.data.items.length ? (
          <EmptyState
            icon={<History className="h-5 w-5" />}
            title="Nenhuma execução encontrada"
            description="As execuções dos agendamentos serão apresentadas aqui. Revise os filtros para consultar outros períodos."
          />
        ) : (
          <Card padding={false} className="overflow-hidden">
            <div className={presentation === "list" ? "hidden overflow-x-auto md:block" : "hidden"}>
              <table className="w-full min-w-[650px] text-left text-sm">
                <thead className="bg-surface-2">
                  <tr>
                    {["Agendamento", "Data e hora", "Situação", "Canais", "Ações"].map((label) => (
                      <RecordActionsHeader
                        key={label}
                        className="p-3 text-xs font-semibold uppercase text-muted-foreground"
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
                  </tr>
                </thead>
                <tbody>
                  {history.data?.items.map((item) => (
                    <tr
                      key={item.id}
                      className="border-t border-border transition-colors hover:bg-surface-1"
                    >
                      <td className="p-3">
                        {item.taskTitle}
                        {item.assignedName && (
                          <span className="mt-1 block text-xs text-muted-foreground">
                            {item.assignedName}
                          </span>
                        )}
                      </td>
                      <td className="p-3">{taskDate(item.dueAt, timezone)}</td>
                      <td className="p-3">
                        <TaskStatus value={item.status} />
                      </td>
                      <td className="p-3">
                        {[
                          ...new Set(
                            item.deliveries.map((delivery) => taskChannelLabels[delivery.channel]),
                          ),
                        ].join(", ") || "—"}
                      </td>
                      <td data-record-actions className="p-3">
                        <RecordActionGroup>
                          <Button
                            variant="ghost"
                            size="icon"
                            data-record-action="view"
                            aria-label="Visualizar execução"
                            title="Visualizar"
                            onClick={() => setSelected(item)}
                          >
                            <Eye className="h-4 w-4" />
                          </Button>
                        </RecordActionGroup>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div
              className={
                presentation === "cards"
                  ? "grid gap-3 p-3 md:grid-cols-2 xl:grid-cols-3"
                  : "grid gap-3 p-3 md:hidden"
              }
            >
              {history.data?.items.map((item) => (
                <RecordCard
                  surface={false}
                  key={item.id}
                  className="rounded-xl border border-border bg-card p-4 shadow-sm"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-medium">{item.taskTitle}</p>
                    <TaskStatus value={item.status} />
                  </div>
                  {item.assignedName && (
                    <p className="mt-2 text-xs text-muted-foreground">{item.assignedName}</p>
                  )}
                  <p className="mt-2 text-sm text-muted-foreground">
                    {taskDate(item.dueAt, timezone)}
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {[
                      ...new Set(
                        item.deliveries.map((delivery) => taskChannelLabels[delivery.channel]),
                      ),
                    ].join(", ") || "—"}
                  </p>
                  <div
                    data-record-actions
                    className="mt-3 flex justify-end border-t border-border pt-2"
                  >
                    <RecordActionGroup>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Visualizar execução"
                        title="Visualizar"
                        onClick={() => setSelected(item)}
                      >
                        <Eye className="h-4 w-4" />
                      </Button>
                    </RecordActionGroup>
                  </div>
                </RecordCard>
              ))}
            </div>
            {history.data && (
              <GridPaginationFooter
                visible={history.data.items.length}
                ariaLabelPrefix="histórico de agendamentos"
                pageSizeOptions={[25, 50, 100]}
                page={page}
                totalPages={history.data.totalPages}
                total={history.data.total}
                pageSize={pageSize}
                onPage={setPage}
                onPageSize={(value) => {
                  setPageSize(value);
                  setPage(1);
                }}
              />
            )}
          </Card>
        )}
        {selected && (
          <Card>
            <div className="mb-3 flex justify-between gap-2">
              <h3 className="font-semibold">Detalhes da execução</h3>
              <Button size="sm" onClick={() => setSelected(null)}>
                Fechar
              </Button>
            </div>
            <p className="mb-2 text-sm font-medium">{selected.taskTitle}</p>
            <TaskStatus value={selected.status} />
            {selected.executionError && <TaskDeliveryFailure code={selected.executionError} />}
            <p className="my-3 text-xs text-muted-foreground">
              {taskDate(selected.dueAt, timezone)}
            </p>
            <ul className="divide-y divide-border">
              {selected.deliveries.map((delivery) => (
                <li key={delivery.id} className="space-y-1 py-3 text-sm">
                  <p className="font-medium">{taskChannelLabels[delivery.channel]}</p>
                  <p className="break-words text-muted-foreground">{delivery.destination}</p>
                  <TaskStatus value={delivery.status} />
                  {delivery.lastError && <TaskDeliveryFailure code={delivery.lastError} />}
                  <p className="text-xs">
                    {taskDate(delivery.sentAt || delivery.createdAt, timezone)}
                  </p>
                </li>
              ))}
            </ul>
            <Button className="mt-3" onClick={() => onView(selected.taskId)}>
              Visualizar tarefa
            </Button>
          </Card>
        )}
      </div>
    </div>
  );
}
