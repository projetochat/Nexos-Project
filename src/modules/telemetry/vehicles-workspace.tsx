import { vehicleDuplicateDraft } from "@/modules/telemetry/vehicle-duplicate-draft";
import { RecordActionGroup } from "@/components/trixus-library/record-action-group";
import { RecordStatusFilter, type RecordStatusFilterValue } from "@/components/trixus-library";
import { ColumnSortButton } from "@/components/trixus-library/column-sort";
import {
  columnSortAria,
  nextColumnSort,
  type ColumnSortState,
} from "@/components/trixus-library/column-sort-state";
import { SectionStack } from "@/components/trixus-library";
import { RecordCard, RecordCardSection, RecordCardFooter } from "@/components/trixus-library";
import {
  DataTable,
  DataTableHead,
  DataTableRow,
  DataTableHeaderCell,
  DataTableBody,
  DataTableCell,
} from "@/components/trixus-library";
import { RecordAction } from "@/components/trixus-library";
import { GridPaginationFooter } from "@/components/trixus-library";
import { RefreshContent, useManualRefresh } from "@/components/trixus-library";
import { FilterGrid } from "@/components/trixus-library";
import { recordCountLabel } from "@/lib/record-count-label";
import { TelemetryLookup } from "./lookup";
import { ClearFiltersButton } from "@/components/trixus-library";
import { ExportExcelButton } from "@/components/trixus-library";
import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Car,
  Plus,
  Eye,
  Copy,
  Pencil,
  Trash2,
  LayoutGrid,
  List,
  ChevronLeft,
  ChevronRight,
  Building2,
  Plug,
} from "lucide-react";
import { toast } from "sonner";
import {
  Button,
  Card,
  EmptyState,
  Field,
  SearchInput,
  Select,
  SectionHeader,
} from "@/components/trixus-library";
import { ConfirmDialog } from "@/components/trixus-library";
import { useIsMobile } from "@/hooks/use-mobile";
import { useTelemetryAccess } from "./access";
import { telemetryManagementApi as api, type TelemetryResource } from "./api";
import { ResourceForm } from "./resources";
import { VehicleAvatar } from "./vehicle-avatar";
const categories: Record<string, string> = {
  moto: "Moto",
  jetski: "Jetski",
  passeio: "Passeio",
  camionete: "Camionete",
  caminhao: "Caminhão",
};
export function VehiclesWorkspace() {
  const manualRefresh = useManualRefresh();
  const access = useTelemetryAccess();
  const qc = useQueryClient();
  const mobile = useIsMobile();
  const [search, setSearch] = React.useState(""),
    [status, setStatus] = React.useState("");
  const [category, setCategory] = React.useState(""),
    [customerId, setCustomerId] = React.useState("");
  const [page, setPage] = React.useState(1),
    [pageSize, setPageSize] = React.useState(25);
  const [view, setView] = React.useState<"list" | "cards">("list");
  const viewTouched = React.useRef(false);
  const [dialog, setDialog] = React.useState<{
    record: TelemetryResource | null;
    readOnly: boolean;
    initialData?: Record<string, unknown>;
  } | null>(null);
  const [deleting, setDeleting] = React.useState<TelemetryResource | null>(null),
    [removing, setRemoving] = React.useState(false);
  const [duplication, setDuplication] = React.useState<string | null>(null);
  const configure = access.user?.permissions?.includes("telemetry.configure") === true;
  const [columnSort, setColumnSort] = React.useState<ColumnSortState>(null);
  const columnKeys: Record<string, string> = {
    "Placa / Nome": "identification",
    Categoria: "category",
    Cliente: "customerName",
    Motorista: "driver",
    Rastreador: "tracker",
    Plataforma: "integrationName",
    Situação: "active",
  };
  const toggleColumnSort = (field: string) => {
    setColumnSort((previous) => nextColumnSort(previous, field));
    setPage(1);
  };
  const query = useQuery({
    queryKey: [
      "telemetry-resources",
      access.key,
      "vehicles",
      search,
      page,
      pageSize,
      status,
      category,
      customerId,
      columnSort,
    ],
    queryFn: ({ signal }) =>
      api.resources("vehicles", search, page, signal, pageSize, status, {
        category,
        customerId,
        sortBy: columnSort?.field,
        sortDirection: columnSort?.direction,
      }),
    enabled: access.allowed,
  });
  React.useEffect(() => {
    if (mobile) setView("cards");
    else if (!viewTouched.current) setView("list");
  }, [mobile]);
  const total = query.data?.total ?? 0,
    totalPages = Math.max(1, Math.ceil(total / pageSize));
  React.useEffect(() => {
    if (query.data) setPage((p) => Math.min(p, totalPages));
  }, [query.data, totalPages]);
  const refresh = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["telemetry-resources", access.key, "vehicles"] }),
      qc.invalidateQueries({ queryKey: ["telemetry-references", access.key] }),
      qc.invalidateQueries({ queryKey: ["telemetry-lookup", access.key] }),
      qc.invalidateQueries({ queryKey: ["telemetry-dashboard"] }),
    ]);
  };
  const duplicate = (row: TelemetryResource) => {
    if (!configure) return;
    setDuplication(row.id);
    setDialog({ record: null, readOnly: false, initialData: vehicleDuplicateDraft(row) });
    setDuplication(null);
  };
  const remove = async () => {
    if (!deleting || !configure || removing) return;
    setRemoving(true);
    try {
      await api.deleteVehicle(deleting.id, deleting.revision);
      await refresh();
      setDeleting(null);
    } catch (e) {
      toast.error((e as Error).message);
      throw e;
    } finally {
      setRemoving(false);
    }
  };
  const actions = (row: TelemetryResource) => (
    <div data-record-actions className="flex justify-end gap-2">
      <RecordActionGroup>
        {[
          {
            label: "Visualizar",
            Icon: Eye,
            run: () => setDialog({ record: row, readOnly: true }),
            show: true,
          },
          { label: "Duplicar", Icon: Copy, run: () => duplicate(row), show: configure },
          {
            label: "Editar",
            Icon: Pencil,
            run: () => setDialog({ record: row, readOnly: false }),
            show: configure,
          },
          { label: "Excluir", Icon: Trash2, run: () => setDeleting(row), show: configure },
        ]
          .filter((x) => x.show)
          .map(({ label, Icon, run }) => (
            <RecordAction
              key={label}
              icon={<Icon />}
              label={label}
              ariaLabel={`${label} ${row.identification}`}
              disabled={duplication === row.id}
              onClick={run}
              danger={label === "Excluir"}
            />
          ))}
      </RecordActionGroup>
    </div>
  );
  const badge = (row: TelemetryResource) => (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs ${row.active === false ? "border-border bg-muted text-muted-foreground" : "border-teal-500/30 bg-teal-500/10 text-teal-700 dark:text-teal-300"}`}
    >
      <span
        aria-hidden="true"
        className={`h-1.5 w-1.5 rounded-full ${row.active === false ? "bg-muted-foreground" : "bg-teal-500"}`}
      />
      {row.active === false ? "Inativo" : "Ativo"}
    </span>
  );
  const footer = (placement: "integrated" | "cards" = "integrated") => (
    <GridPaginationFooter
      placement={placement}
      visible={query.data?.items.length ?? 0}
      total={total}
      page={page}
      totalPages={totalPages}
      pageSize={pageSize}
      onPage={setPage}
      onPageSize={(next) => {
        setPageSize(next);
        setPage(1);
      }}
      navigationDisabled={query.isFetching}
      footerAttributes={{ "data-vehicle-table-chrome": true }}
      selectAttributes={{ "data-vehicle-page-size": true }}
    />
  );
  if (!access.allowed)
    return (
      <p role="status">
        {access.pending
          ? "Carregando permissões..."
          : "Seu perfil não possui acesso à Gestão de Telemetria."}
      </p>
    );
  return (
    <SectionStack>
      <SectionHeader
        title="Veículos"
        subtitle={query.isPending ? "Carregando veículos..." : recordCountLabel(total)}
        actions={
          <div className="flex items-center justify-end gap-2">
            {configure && (
              <Button
                variant="primary"
                size="sm"
                onClick={() => setDialog({ record: null, readOnly: false })}
              >
                <Plus className="h-3.5 w-3.5" />
                Novo veículo
              </Button>
            )}
          </div>
        }
      />
      <Card>
        <FilterGrid className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))_auto]">
          <Field label="Busca">
            <SearchInput
              value={search}
              onChange={(value) => {
                setSearch(value);
                setPage(1);
              }}
              placeholder="Buscar por placa ou identificação..."
            />
          </Field>
          <RecordStatusFilter
            value={(status || "all") as RecordStatusFilterValue}
            onChange={(value) => {
              setStatus(value === "all" ? "" : value);
              setPage(1);
            }}
          />
          <Field label="Categoria">
            <Select
              aria-label="Categoria"
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                setPage(1);
              }}
            >
              <option value="">Todas</option>
              {Object.entries(categories).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <TelemetryLookup
            kind="vehicle-customers"
            label="Cliente"
            value={customerId}
            onChange={(id) => {
              setCustomerId(id);
              setPage(1);
            }}
          />
          {(search.trim() || status || category || customerId) && (
            <div className="flex items-end">
              <ClearFiltersButton
                onClick={() => {
                  setSearch("");
                  setStatus("");
                  setCategory("");
                  setCustomerId("");
                  setPage(1);
                }}
              />
            </div>
          )}
        </FilterGrid>
      </Card>
      <div data-listing-toolbar className="flex justify-end gap-1">
        <ExportExcelButton
          fileName="veiculos"
          headers={[
            "Placa / Nome",
            "Categoria",
            "Cliente",
            "Motorista",
            "Rastreador",
            "Plataforma",
            "Situação",
          ]}
          rows={(query.data?.items ?? []).map((row) => [
            String(row.identification ?? ""),
            categories[String(row.category)] ?? "—",
            String(row.customerName ?? "Não informado"),
            String(row.driver ?? ""),
            String(row.tracker ?? ""),
            String(row.integrationName ?? "Não informado"),
            row.active === false ? "Inativo" : "Ativo",
          ])}
          disabled={query.isFetching || query.isError}
        />
        {[
          { mode: "cards" as const, Icon: LayoutGrid, label: "Apresentação em cards" },
          { mode: "list" as const, Icon: List, label: "Apresentação em lista" },
        ].map(({ mode, Icon, label }) => (
          <Button
            key={mode}
            variant={view === mode ? "primary" : "secondary"}
            size="sm"
            className="!h-9 !w-9 !p-0"
            aria-label={label}
            title={label}
            aria-pressed={view === mode}
            onClick={() => {
              viewTouched.current = true;
              setView(mode);
            }}
          >
            <Icon className="h-4 w-4" />
          </Button>
        ))}
      </div>
      <RefreshContent refreshing={manualRefresh.refreshing}>
        {query.isPending ? (
          <Card>Carregando veículos...</Card>
        ) : query.isError ? (
          <Card>
            <p role="alert">Não foi possível carregar os veículos.</p>
            <Button variant="secondary" onClick={() => void query.refetch()}>
              Tentar novamente
            </Button>
          </Card>
        ) : !query.data.items.length ? (
          <EmptyState
            icon={<Car className="h-5 w-5" />}
            title="Nenhum veículo encontrado"
            description="Ajuste os filtros ou cadastre um novo veículo."
          />
        ) : view === "list" ? (
          <Card padding={false} className="overflow-hidden">
            <div className="overflow-x-auto">
              <DataTable data-vehicle-table-chrome className="w-full text-left text-sm">
                <DataTableHead className="border-b border-border bg-secondary text-[11px] uppercase tracking-wider text-muted-foreground">
                  <DataTableRow>
                    {[
                      "Placa / Nome",
                      "Categoria",
                      "Cliente",
                      "Motorista",
                      "Rastreador",
                      "Plataforma",
                      "Situação",
                      "Ações",
                    ].map((x) => (
                      <DataTableHeaderCell
                        key={x}
                        aria-sort={columnSortAria(columnSort, columnKeys[x])}
                        className={`whitespace-nowrap px-4 py-3 ${x === "Ações" ? "text-center" : ""}`}
                      >
                        {x === "Ações" ? (
                          <span
                            data-vehicle-actions-title
                            className="ml-auto block text-center"
                            style={{ width: configure ? 168 : 36 }}
                          >
                            Ações
                          </span>
                        ) : (
                          <ColumnSortButton
                            label={x}
                            direction={
                              columnKeys[x] && columnSort?.field === columnKeys[x]
                                ? columnSort.direction
                                : undefined
                            }
                            onClick={() => toggleColumnSort(columnKeys[x])}
                          />
                        )}
                      </DataTableHeaderCell>
                    ))}
                  </DataTableRow>
                </DataTableHead>
                <DataTableBody>
                  {query.data.items.map((row) => (
                    <DataTableRow
                      key={row.id}
                      className="border-b border-border last:border-b-0 hover:bg-muted/40"
                    >
                      <DataTableCell className="px-4 py-3">
                        <span className="flex items-center gap-3 font-medium">
                          <VehicleAvatar record={row} />
                          {String(row.identification ?? "")}
                        </span>
                      </DataTableCell>
                      <DataTableCell className="px-4 py-3">
                        {categories[String(row.category)] ?? "—"}
                      </DataTableCell>
                      <DataTableCell className="px-4 py-3">
                        {String(row.customerName ?? "Não informado")}
                      </DataTableCell>
                      <DataTableCell className="px-4 py-3">
                        {String(row.driver ?? "Não informado")}
                      </DataTableCell>
                      <DataTableCell className="px-4 py-3">
                        {String(row.tracker ?? "Não informado")}
                      </DataTableCell>
                      <DataTableCell className="px-4 py-3">
                        {String(row.integrationName ?? "Não informado")}
                      </DataTableCell>
                      <DataTableCell className="px-4 py-3">{badge(row)}</DataTableCell>
                      <DataTableCell className="px-4 py-3">{actions(row)}</DataTableCell>
                    </DataTableRow>
                  ))}
                </DataTableBody>
              </DataTable>
            </div>
            {footer()}
          </Card>
        ) : (
          <>
            <div data-vehicle-cards className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {query.data.items.map((row) => (
                <RecordCard
                  key={row.id}
                  padding={false}
                  className="flex min-w-0 flex-col overflow-hidden"
                >
                  <RecordCardSection className="p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <VehicleAvatar record={row} />
                        <p className="min-w-0 truncate font-semibold">
                          {String(row.identification ?? "")}
                        </p>
                      </div>
                      {badge(row)}
                    </div>
                    <div className="mt-2 space-y-1 text-sm text-muted-foreground">
                      <p className="flex items-center gap-2">
                        <Car className="h-4 w-4 shrink-0" />
                        {categories[String(row.category)] ?? "—"}
                      </p>
                      <p className="flex min-w-0 items-center gap-2">
                        <Building2 className="h-4 w-4 shrink-0" />
                        <span className="truncate">
                          {"Cliente: "}
                          {String(row.customerName ?? "Não informado")}
                        </span>
                      </p>
                      <p className="flex min-w-0 items-center gap-2">
                        <Plug className="h-4 w-4 shrink-0" />
                        <span className="truncate">
                          {"Plataforma: "}
                          {String(row.integrationName ?? "Não informado")}
                        </span>
                      </p>
                    </div>
                  </RecordCardSection>
                  <RecordCardFooter className="mx-4 mt-auto border-t border-border py-2">
                    {actions(row)}
                  </RecordCardFooter>
                </RecordCard>
              ))}
            </div>
            {footer("cards")}
          </>
        )}
      </RefreshContent>
      {dialog && (
        <ResourceForm
          kind="vehicles"
          record={dialog.record}
          initialData={dialog.initialData}
          readOnly={dialog.readOnly}
          onClose={() => setDialog(null)}
          onSaved={async () => {
            await refresh();
            setDialog(null);
          }}
        />
      )}
      <ConfirmDialog
        open={!!deleting}
        onClose={() => {
          if (!removing) setDeleting(null);
        }}
        title="Excluir veículo"
        description={
          <>
            {"Excluir "}
            <strong className="font-semibold text-foreground">{`"${String(deleting?.identification ?? "")}"`}</strong>
            {" do cadastro? O histórico das ocorrências será preservado."}
          </>
        }
        confirmLabel="Excluir"
        pendingLabel="Excluindo..."
        destructive
        onConfirm={remove}
      />
    </SectionStack>
  );
}
