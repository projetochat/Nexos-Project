import { NumberInput } from "@/components/trixus-library/typed-inputs";
import { RecordActionGroup } from "@/components/trixus-library/record-action-group";
import { ColumnSortButton } from "@/components/trixus-library/column-sort";
import {
  columnSortAria,
  nextColumnSort,
  type ColumnSortState,
} from "@/components/trixus-library/column-sort-state";
import { SectionStack } from "@/components/trixus-library";
import { RecordCard, RecordCardSection } from "@/components/trixus-library";
import { toast } from "sonner";
import { showRequiredFieldsToast } from "@/lib/required-fields";
import { PresentationToggleButton } from "@/components/trixus-library";
import {
  DataTable,
  DataTableHeaderCell,
  DataTableHead,
  DataTableRow,
  DataTableBody,
  DataTableCell,
} from "@/components/trixus-library";
import { ExportExcelButton } from "@/components/trixus-library";
import { useIsMobile } from "@/hooks/use-mobile";
import { LayoutGrid, List, Copy } from "lucide-react";
import { createPortal } from "react-dom";
import { ModuleSettingsActionsTarget } from "@/components/module-settings-actions";
import { recordCountLabel } from "@/lib/record-count-label";
import { FilterGrid } from "@/components/trixus-library";
import {
  RefreshButton,
  RefreshLoading,
  RefreshContent,
  useManualRefresh,
} from "@/components/trixus-library";
import { ClearFiltersButton } from "@/components/trixus-library";
import { GridPaginationFooter } from "@/components/trixus-library";
import { registrationSaveLabel } from "@/lib/registration-button";
import { PasswordVisibilityInput } from "@/components/trixus-library/password-input";
import { apiErrorMessageWithRequestId, TrixusApiError } from "@/lib/trixus-api";
import { SettingsBackLink } from "@/components/settings-hub";
import { VehiclesWorkspace } from "./vehicles-workspace";
import {
  ProfilePhotoMenu,
  ProfilePhotoMenuButton,
  ProfileCameraModal,
} from "@/components/profile-photo-controls";
import { usePhotoCropper } from "@/hooks/use-photo-cropper";
import { VehicleAvatar, type VehiclePhotoDraft } from "./vehicle-avatar";
import { TelemetryLookup } from "./lookup";
import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  Plus,
  Settings,
  Radio,
  Car,
  ShieldCheck,
  RefreshCw,
  Eye,
  Pencil,
  Plug,
  ExternalLink,
  Upload,
  Trash2,
  Camera,
} from "lucide-react";
import {
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  Select,
  Textarea,
  SectionHeader,
  SearchInput,
} from "@/components/trixus-library";
import { Modal } from "@/components/trixus-library";
import { Switch } from "@/components/ui/switch";
import { AppShell, PageContainer } from "@/components/app-shell";
import { useTelemetryAccess } from "./access";
import {
  telemetryManagementApi as api,
  type ResourceKind,
  type TelemetryResource,
  type TelemetryReferences,
} from "./api";
import { loadAllIntegrationPages } from "./resource-pagination";
const titles = { integrations: "Integrações", vehicles: "Veículos", rules: "Eventos" };
const singular = { integrations: "integração", vehicles: "veículo", rules: "evento" };
export function TelemetryResources({
  kind,
  settingsContext = false,
  embedded = false,
}: {
  kind: ResourceKind;
  settingsContext?: boolean;
  embedded?: boolean;
}) {
  const access = useTelemetryAccess();
  if (embedded)
    return kind === "vehicles" ? (
      <VehiclesWorkspace key={access.key + kind} />
    ) : (
      <ResourceWorkspace key={access.key + kind} kind={kind} />
    );
  return (
    <AppShell>
      <PageContainer>
        {settingsContext && <SettingsBackLink />}
        {kind === "vehicles" ? (
          <VehiclesWorkspace key={access.key + kind} />
        ) : (
          <ResourceWorkspace key={access.key + kind} kind={kind} />
        )}
      </PageContainer>
    </AppShell>
  );
}
function ResourceWorkspace({ kind }: { kind: ResourceKind }) {
  const mobile = useIsMobile();
  const [view, setView] = React.useState<"list" | "cards">("list");
  const cards = mobile || view === "cards";
  const actionsTarget = React.useContext(ModuleSettingsActionsTarget);
  const access = useTelemetryAccess("telemetry.settings.configure");
  const qc = useQueryClient();
  const manualRefresh = useManualRefresh();
  const [search, setSearch] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(25);
  const [integrationId, setIntegrationId] = React.useState("");
  const [category, setCategory] = React.useState("");
  const [severity, setSeverity] = React.useState("");
  const [dialog, setDialog] = React.useState<{
    record: TelemetryResource | null;
    readOnly: boolean;
    initialData?: Record<string, unknown>;
  } | null>(null);
  const [columnSort, setColumnSort] = React.useState<ColumnSortState>(null);
  const columnKeys: Record<string, string> = {
    "Placa / Nome": "identification",
    Cliente: "customerName",
    Evento: "name",
    Código: "externalCode",
    Categoria: "category",
    Classificação: "severity",
    Plataforma: "integrationName",
    Situação: "active",
  };
  const toggleColumnSort = (field: string) => {
    setColumnSort((previous) => nextColumnSort(previous, field));
    setPage(1);
  };
  const rows = useQuery({
    queryKey: [
      "telemetry-resources",
      access.key,
      kind,
      search,
      page,
      pageSize,
      integrationId,
      category,
      severity,
      columnSort,
    ],
    queryFn: async ({ signal }) => {
      if (kind !== "integrations")
        return api.resources(kind, search, page, signal, pageSize, "", {
          integrationId,
          category,
          severity,
          sortBy: columnSort?.field,
          sortDirection: columnSort?.direction,
        });
      return loadAllIntegrationPages(
        (integrationPage, integrationPageSize, requestSignal) =>
          api.resources(kind, "", integrationPage, requestSignal, integrationPageSize),
        signal,
      );
    },
    enabled: access.allowed,
    ...(kind === "integrations"
      ? {
          staleTime: Infinity,
          refetchOnMount: false,
          refetchOnWindowFocus: false,
          refetchOnReconnect: false,
          refetchInterval: false as const,
          retry: false,
        }
      : {}),
  });
  const refs = useQuery({
    queryKey: ["telemetry-references", access.key],
    queryFn: ({ signal }) => api.references("", signal),
    enabled: access.allowed,
    ...(kind === "integrations"
      ? {
          staleTime: Infinity,
          refetchOnMount: false,
          refetchOnWindowFocus: false,
          refetchOnReconnect: false,
          refetchInterval: false as const,
          retry: false,
        }
      : {}),
  });
  React.useEffect(() => {
    if (rows.data)
      setPage((current) => Math.min(current, Math.max(1, Math.ceil(rows.data.total / pageSize))));
  }, [rows.data, pageSize]);
  const configure = access.user?.permissions?.includes("telemetry.settings.configure") === true;
  const Icon = kind === "vehicles" ? Car : kind === "rules" ? ShieldCheck : Plug;
  if (!access.allowed)
    return (
      <p role="status">
        {access.pending
          ? "Carregando permissões..."
          : "Seu perfil não possui acesso à Gestão de Telemetria."}
      </p>
    );
  if (kind === "rules" && dialog)
    return (
      <ResourceForm
        inline
        initialData={dialog.initialData}
        kind={kind}
        record={dialog.record}
        readOnly={dialog.readOnly}
        references={refs.data}
        onClose={() => setDialog(null)}
        onSaved={async () => {
          await qc.invalidateQueries({ queryKey: ["telemetry-resources", access.key] });
          await qc.invalidateQueries({ queryKey: ["telemetry-references", access.key] });
          setDialog(null);
        }}
      />
    );
  const name = (
    collection: TelemetryResource[] | { id: string; name: string }[] | undefined,
    id: unknown,
  ) => collection?.find((x) => x.id === id)?.name ?? "Não informado";
  const paginationFooter = (placement: "integrated" | "cards" = "integrated") =>
    rows.data && rows.data.items.length > 0 ? (
      <GridPaginationFooter
        placement={placement}
        visible={rows.data.items.length}
        total={rows.data.total}
        page={page}
        totalPages={Math.max(1, Math.ceil(rows.data.total / pageSize))}
        pageSize={pageSize}
        onPage={(next) => {
          if (!rows.isFetching) setPage(next);
        }}
        onPageSize={(next) => {
          setPageSize(next);
          setPage(1);
        }}
        ariaLabelPrefix={titles[kind].toLowerCase()}
      />
    ) : null;
  const ruleActions = (row: TelemetryResource) => (
    <div data-record-actions className="flex justify-end gap-2">
      <RecordActionGroup>
        <Button
          variant="ghost"
          size="icon"
          title="Visualizar"
          aria-label={`Visualizar ${row.name}`}
          onClick={() => setDialog({ record: row, readOnly: true })}
        >
          <Eye className="h-4 w-4" />
        </Button>
        {configure && (
          <>
            <Button
              variant="ghost"
              size="icon"
              title="Duplicar"
              aria-label={`Duplicar ${row.name}`}
              onClick={() =>
                setDialog({
                  record: null,
                  readOnly: false,
                  initialData: { ...row, name: `${row.name} - cópia`, externalCode: "" },
                })
              }
            >
              <Copy className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              title="Editar"
              aria-label={`Editar ${row.name}`}
              onClick={() => setDialog({ record: row, readOnly: false })}
            >
              <Pencil className="h-4 w-4" />
            </Button>
          </>
        )}
      </RecordActionGroup>
    </div>
  );
  const headerActions = (
    <div className="flex gap-2">
      <RefreshButton
        refresh={manualRefresh}
        fetching={rows.isFetching}
        onRefresh={() => rows.refetch({ throwOnError: true })}
      />
      {configure && (
        <Button
          size="sm"
          data-registration-action
          onClick={() => setDialog({ record: null, readOnly: false })}
        >
          <Plus className="h-4 w-4" />
          Nov{kind === "integrations" ? "a" : "o"} {singular[kind]}
        </Button>
      )}
    </div>
  );
  return (
    <SectionStack>
      {actionsTarget && createPortal(headerActions, actionsTarget)}
      <SectionHeader
        title={titles[kind]}
        subtitle={recordCountLabel(rows.data?.total ?? 0)}
        actions={actionsTarget === undefined ? headerActions : undefined}
      />
      {kind !== "integrations" && (
        <Card>
          <FilterGrid className="flex flex-wrap items-end gap-3">
            <div className="min-w-0 flex-[2] basis-60">
              <Field label="Busca">
                <SearchInput
                  value={search}
                  onChange={(value) => {
                    setSearch(value);
                    setPage(1);
                  }}
                  placeholder={`Buscar ${singular[kind]}...`}
                />
              </Field>
            </div>
            {kind === "rules" && (
              <>
                <div className="min-w-0 flex-1 basis-44">
                  <TelemetryLookup
                    kind="integrations"
                    label="Plataforma de origem"
                    value={integrationId}
                    onChange={(id) => {
                      setIntegrationId(id);
                      setPage(1);
                    }}
                  />
                </div>
                <div className="min-w-0 flex-1 basis-40">
                  <TelemetryLookup
                    kind="rule-categories"
                    label="Categoria"
                    value={category}
                    onChange={(value) => {
                      setCategory(value);
                      setPage(1);
                    }}
                  />
                </div>
                <div className="min-w-0 flex-1 basis-40">
                  <Field label="Classificação">
                    <Select
                      value={severity}
                      onChange={(e) => {
                        setSeverity(e.target.value);
                        setPage(1);
                      }}
                    >
                      <option value="">Todas</option>
                      <option value="normal">Normal</option>
                      <option value="alert">Alerta</option>
                      <option value="urgent">Urgente</option>
                    </Select>
                  </Field>
                </div>
                {(search.trim() || integrationId || category || severity) && (
                  <ClearFiltersButton
                    onClick={() => {
                      setSearch("");
                      setIntegrationId("");
                      setCategory("");
                      setSeverity("");
                      setPage(1);
                    }}
                  />
                )}
              </>
            )}
          </FilterGrid>
        </Card>
      )}
      {kind === "rules" && (
        <div data-listing-toolbar className="flex justify-end gap-2">
          <ExportExcelButton
            fileName="eventos-telemetria"
            headers={["Evento", "Código", "Categoria", "Classificação", "Plataforma", "Situação"]}
            rows={(rows.data?.items ?? []).map((row) => [
              row.name,
              String(row.externalCode ?? ""),
              String(row.category ?? ""),
              ({ normal: "Normal", alert: "Alerta", urgent: "Urgente" } as Record<string, string>)[
                String(row.severity)
              ] ?? "",
              String(row.integrationName ?? name(refs.data?.integrations, row.integrationId)),
              row.active === false ? "Inativo" : "Ativo",
            ])}
            disabled={rows.isFetching || rows.isError}
          />
          <PresentationToggleButton
            mode="cards"
            data-presentation-toggle
            size="icon"
            variant={view === "cards" ? "primary" : "secondary"}
            aria-label="Apresentar eventos em cards"
            title="Cards"
            aria-pressed={view === "cards"}
            onClick={() => setView("cards")}
          />
          <PresentationToggleButton
            mode="list"
            data-presentation-toggle
            size="icon"
            variant={view === "list" ? "primary" : "secondary"}
            aria-label="Apresentar eventos em lista"
            title="Lista"
            aria-pressed={view === "list"}
            onClick={() => setView("list")}
          />
        </div>
      )}
      <RefreshContent refreshing={manualRefresh.refreshing}>
        {rows.isPending ? (
          <Card>Carregando cadastros...</Card>
        ) : rows.isError ? (
          <Card>
            <p role="alert">Não foi possível carregar os cadastros.</p>
            <Button
              size="sm"
              data-registration-action
              variant="secondary"
              onClick={() => void rows.refetch()}
            >
              Tentar novamente
            </Button>
          </Card>
        ) : !rows.data.items.length ? (
          <EmptyState
            icon={<Icon className="h-5 w-5" />}
            title="Nenhum cadastro encontrado"
            description={
              search || integrationId || category || severity
                ? "Altere os filtros para pesquisar."
                : `Cadastre ${kind === "integrations" ? "uma integração" : "um " + singular[kind]} para começar.`
            }
          />
        ) : kind !== "integrations" && !cards ? (
          <Card padding={false}>
            <div className="overflow-x-auto">
              <DataTable className="w-full text-left text-sm">
                <DataTableHead className="bg-surface-1 text-xs uppercase text-muted-foreground">
                  <DataTableRow>
                    {(kind === "vehicles"
                      ? ["Placa / Nome", "Categoria", "Cliente", "Plataforma", "Situação", "Ações"]
                      : [
                          "Evento",
                          "Código",
                          "Categoria",
                          "Classificação",
                          "Plataforma",
                          "Situação",
                          "Ações",
                        ]
                    ).map((label) => (
                      <DataTableHeaderCell
                        key={label}
                        aria-sort={columnSortAria(columnSort, columnKeys[label])}
                        className="whitespace-nowrap px-4 py-3"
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
                  {rows.data.items.map((row) => (
                    <DataTableRow key={row.id} className="border-t border-border hover:bg-muted/40">
                      <DataTableCell className="whitespace-nowrap px-4 py-3 font-medium">
                        {kind === "vehicles" ? (
                          <span className="flex items-center gap-3">
                            <VehicleAvatar record={row} />
                            {String(row.identification ?? "")}
                          </span>
                        ) : (
                          row.name
                        )}
                      </DataTableCell>
                      <DataTableCell className="px-4 py-3">
                        {kind === "vehicles"
                          ? ((
                              {
                                moto: "Moto",
                                jetski: "Jetski",
                                passeio: "Passeio",
                                camionete: "Camionete",
                                caminhao: "Caminhão",
                              } as Record<string, string>
                            )[String(row.category)] ?? "—")
                          : String(row.externalCode)}
                      </DataTableCell>
                      <DataTableCell className="px-4 py-3">
                        {kind === "vehicles"
                          ? String(row.customerName ?? name(refs.data?.customers, row.customerId))
                          : String(row.category || "—")}
                      </DataTableCell>
                      {kind === "rules" && (
                        <DataTableCell className="px-4 py-3">
                          <span
                            className={
                              "rounded-full px-2 py-1 text-xs " +
                              (row.severity === "urgent"
                                ? "bg-red-50 text-red-700"
                                : row.severity === "alert"
                                  ? "bg-amber-50 text-amber-800"
                                  : "bg-blue-50 text-blue-700")
                            }
                          >
                            {
                              (
                                { normal: "Normal", alert: "Alerta", urgent: "Urgente" } as Record<
                                  string,
                                  string
                                >
                              )[String(row.severity)]
                            }
                          </span>
                        </DataTableCell>
                      )}
                      <DataTableCell className="px-4 py-3">
                        {String(
                          row.integrationName ?? name(refs.data?.integrations, row.integrationId),
                        )}
                      </DataTableCell>
                      <DataTableCell className="px-4 py-3">
                        <span className="rounded-full bg-muted px-2 py-1 text-xs">
                          {row.active === false ? "Inativo" : "Ativo"}
                        </span>
                      </DataTableCell>
                      <DataTableCell data-record-actions className="px-4 py-3">
                        <RecordActionGroup>{ruleActions(row)}</RecordActionGroup>
                      </DataTableCell>
                    </DataTableRow>
                  ))}
                </DataTableBody>
              </DataTable>
            </div>
            {paginationFooter()}
          </Card>
        ) : (
          <div
            className={
              kind === "integrations"
                ? "grid gap-3 md:grid-cols-2 xl:grid-cols-3"
                : "grid gap-3 md:grid-cols-2 xl:grid-cols-3"
            }
          >
            {rows.data.items.map((row) => (
              <RecordCard padding={false} key={row.id} className="flex min-w-0 flex-col !p-0">
                <RecordCardSection className="flex min-w-0 items-start gap-3 p-4">
                  <div className="rounded-xl bg-primary/10 p-3 text-primary">
                    <Icon className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h2 className="break-words text-base font-semibold leading-snug">{row.name}</h2>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {kind === "integrations"
                        ? row.provider === "ssx"
                          ? "System Sat / SSX"
                          : "Getrak"
                        : kind === "vehicles"
                          ? String(row.identification)
                          : String(row.externalCode)}
                    </p>
                  </div>
                  {kind === "integrations" && (
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Visualizar ${row.name}`}
                      onClick={() => setDialog({ record: row, readOnly: true })}
                    >
                      <Eye className="h-4 w-4" />
                    </Button>
                  )}
                </RecordCardSection>
                <RecordCardSection className="space-y-2 border-t border-border p-4 text-sm">
                  {kind === "integrations" ? (
                    row.provider === "ssx" ? (
                      <>
                        <span
                          className={`inline-flex rounded-full px-2 py-1 text-xs ${row.connectionStatus === "streaming" || row.connectionStatus === "test_succeeded" ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200" : row.connectionStatus === "error" ? "bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-200" : "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200"}`}
                        >
                          {row.connectionStatus === "streaming"
                            ? "Recebendo eventos"
                            : row.connectionStatus === "reconnecting"
                              ? "Reconectando"
                              : row.connectionStatus === "stopped"
                                ? "Recebimento pausado"
                                : row.connectionStatus === "test_succeeded"
                                  ? "Conexão aprovada"
                                  : row.connectionStatus === "error"
                                    ? "Falha de conexão"
                                    : "Aguardando teste"}
                        </span>
                        <p className="text-muted-foreground">
                          Credencial:{" "}
                          {row.credentialConfigured === true ? "configurada" : "não configurada"}
                        </p>
                        <p className="text-muted-foreground">
                          Última sincronização:{" "}
                          {typeof row.lastSyncAt === "string"
                            ? new Date(row.lastSyncAt)
                                .toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })
                                .replace(", ", " ")
                            : "nenhuma"}
                        </p>
                      </>
                    ) : (
                      <>
                        <span
                          className={`inline-flex rounded-full px-2 py-1 text-xs ${row.connectionStatus === "streaming" || row.connectionStatus === "test_succeeded" ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200" : row.connectionStatus === "error" ? "bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-200" : "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200"}`}
                        >
                          {row.connectionStatus === "streaming"
                            ? "Recebendo eventos"
                            : row.connectionStatus === "reconnecting"
                              ? "Reconectando"
                              : row.connectionStatus === "stopped"
                                ? "Recebimento pausado"
                                : row.connectionStatus === "test_succeeded"
                                  ? "Conexão aprovada"
                                  : row.connectionStatus === "error"
                                    ? "Falha de conexão"
                                    : "Aguardando teste"}
                        </span>
                        <p className="text-muted-foreground">
                          Credencial:{" "}
                          {row.credentialConfigured === true ? "configurada" : "não configurada"}
                        </p>
                        <p className="text-muted-foreground">
                          Último ping:{" "}
                          {typeof row.lastPingAt === "string"
                            ? new Date(row.lastPingAt)
                                .toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })
                                .replace(", ", " ")
                            : "ainda não observado"}
                        </p>
                        <p className="text-muted-foreground">
                          Último evento:{" "}
                          {typeof row.lastSyncAt === "string"
                            ? new Date(row.lastSyncAt)
                                .toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })
                                .replace(", ", " ")
                            : "nenhum recebido"}
                        </p>
                      </>
                    )
                  ) : kind === "vehicles" ? (
                    <>
                      <p>
                        Cliente:{" "}
                        {String(row.customerName ?? name(refs.data?.customers, row.customerId))}
                      </p>
                      <p>
                        Plataforma:{" "}
                        {String(
                          row.integrationName ?? name(refs.data?.integrations, row.integrationId),
                        )}
                      </p>
                      <p>{row.active === false ? "Inativo" : "Cadastrado"}</p>
                    </>
                  ) : (
                    <>
                      <p>
                        Classificação:{" "}
                        {
                          (
                            { normal: "Normal", alert: "Alerta", urgent: "Urgente" } as Record<
                              string,
                              string
                            >
                          )[String(row.severity)]
                        }
                      </p>
                      <p>
                        Plataforma:{" "}
                        {String(
                          row.integrationName ?? name(refs.data?.integrations, row.integrationId),
                        )}
                      </p>
                      <p>{row.active ? "Ativo" : "Inativo"}</p>
                    </>
                  )}
                </RecordCardSection>
                <div
                  data-record-actions
                  className="mt-auto flex justify-end gap-2 border-t border-border p-3"
                >
                  <RecordActionGroup>
                    {kind === "rules"
                      ? ruleActions(row)
                      : configure && (
                          <Button
                            data-registration-action
                            variant="secondary"
                            size="sm"
                            onClick={() => setDialog({ record: row, readOnly: false })}
                          >
                            {kind === "integrations" ? (
                              <Settings className="h-4 w-4" />
                            ) : (
                              <Pencil className="h-4 w-4" />
                            )}
                            {kind === "integrations" ? "Configurar" : "Editar"}
                          </Button>
                        )}
                  </RecordActionGroup>
                </div>
              </RecordCard>
            ))}
          </div>
        )}
        {kind !== "integrations" &&
          cards &&
          rows.data &&
          rows.data.items.length > 0 &&
          paginationFooter("cards")}
      </RefreshContent>
      {dialog && (
        <ResourceForm
          kind={kind}
          record={dialog.record}
          readOnly={dialog.readOnly}
          references={refs.data}
          onClose={() => setDialog(null)}
          onSaved={async () => {
            await Promise.all([
              qc.invalidateQueries({ queryKey: ["telemetry-resources", access.key] }),
              qc.invalidateQueries({ queryKey: ["telemetry-references", access.key] }),
            ]);
            setDialog(null);
          }}
        />
      )}
    </SectionStack>
  );
}
export function ResourceForm({
  kind,
  record,
  readOnly,
  references,
  onClose,
  onSaved,
  inline = false,
  initialData,
}: {
  kind: ResourceKind;
  record: TelemetryResource | null;
  readOnly: boolean;
  inline?: boolean;
  initialData?: Record<string, unknown>;
  references?: TelemetryReferences;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const defaults: Record<string, unknown> =
    kind === "integrations"
      ? {
          name: "",
          provider: "getrak",
          mode: "api",
          baseUrl: "",
          intervalMinutes: 60,
          centralToken: "",
          username: "",
          central: "",
          password: "",
          clientId: "",
          vehicleId: "",
          timeZone: "America/Sao_Paulo",
          hashCentral: "",
          hashAuth: "",
          clientIntegrationCodeBus: "",
        }
      : kind === "vehicles"
        ? {
            identification: "",
            withoutPlate: false,
            driver: "",
            tracker: "",
            chassis: "",
            category: "",
            customerId: "",
            integrationId: "",
            externalId: "",
            active: true,
            photo: undefined,
          }
        : {
            name: "",
            integrationId: "",
            externalCode: "",
            category: "",
            severity: "normal",
            active: true,
            sound: "off",
            volume: 50,
            repeatSeconds: 0,
            messageTemplate: "",
            responseMinutes: null,
            automaticCommunication: false,
            followups: [],
            escalation: [],
          };
  const [draft, setDraft] = React.useState(() =>
    Object.fromEntries(
      Object.keys(defaults).map((k) => [
        k,
        initialData?.[k] ??
          (k === "timeZone" ? record?.[k] || defaults[k] : (record?.[k] ?? defaults[k])),
      ]),
    ),
  );
  const photoInput = React.useRef<HTMLInputElement>(null);
  const photoAnchor = React.useRef<HTMLButtonElement>(null);
  const [photoMenuOpen, setPhotoMenuOpen] = React.useState(false);
  const [cameraOpen, setCameraOpen] = React.useState(false);
  const [error, setErrorState] = React.useState("");
  const setError = (message: string) => {
    if (kind === "vehicles" && message) {
      toast.error(message, { position: "top-right" });
      setErrorState("");
    } else setErrorState(message);
  };
  const [saving, setSaving] = React.useState(false);
  const [connectionTesting, setConnectionTesting] = React.useState(false);
  const [editingSsxCredentials, setEditingSsxCredentials] = React.useState(
    record?.provider !== "ssx" || record.credentialConfigured !== true,
  );
  const [tab, setTab] = React.useState("general");
  const [requiredAttempted, setRequiredAttempted] = React.useState(false);
  const set = (key: string, value: unknown) => setDraft((d) => ({ ...d, [key]: value }));
  const photoCrop = usePhotoCropper(
    (dataUrl) => {
      const prefix = "data:image/jpeg;base64,";
      if (!dataUrl.startsWith(prefix)) return;
      const base64 = dataUrl.slice(prefix.length);
      if (atob(base64).length > 256 * 1024) {
        setError("A foto recortada deve ter até 256 KB. Escolha uma imagem menor.");
        return;
      }
      set("photo", { mimeType: "image/jpeg", base64 });
      setError("");
    },
    kind === "vehicles" && !readOnly,
  );
  const [plateTouched, setPlateTouched] = React.useState(false);
  const plateErrorId = React.useId();
  const isPlate = kind === "vehicles" && draft.withoutPlate !== true;
  const validPlate = /^(?:[A-Za-z]{3}-?[0-9]{4}|[A-Za-z]{3}[0-9][A-Za-z][0-9]{2})$/.test(
    String(draft.identification ?? "").trim(),
  );
  const plateInvalid = isPlate && plateTouched && !validPlate;
  const plateMessage =
    "Formato de placa inválido. Use ABC-1234 (antiga) ou ABC1D23 (Mercosul, sem hífen).";
  const input = (key: string, label: string, required = false, type = "text", disabled = false) => (
    <Field label={required ? label + " *" : label}>
      {type === "password" ? (
        <PasswordVisibilityInput
          required={required}
          value={String(draft[key] ?? "")}
          disabled={readOnly || disabled || saving}
          maxLength={1024}
          autoComplete="new-password"
          autoCapitalize="off"
          spellCheck={false}
          aria-invalid={
            (key === "identification" && plateInvalid) ||
            (requiredAttempted && required && !String(draft[key] ?? "").trim()) ||
            undefined
          }
          onChange={(e) => set(key, e.target.value)}
        />
      ) : (
        <Input
          type={type}
          required={required}
          value={String(draft[key] ?? "")}
          disabled={readOnly || disabled || saving}
          maxLength={
            ["centralToken", "password"].includes(key)
              ? 1024
              : key === "chassis"
                ? 30
                : key === "identification" && draft.withoutPlate !== true
                  ? 8
                  : 191
          }
          aria-invalid={
            (key === "identification" && plateInvalid) ||
            (requiredAttempted && required && !String(draft[key] ?? "").trim()) ||
            undefined
          }
          aria-describedby={key === "identification" && plateInvalid ? plateErrorId : undefined}
          autoCapitalize={key === "identification" && isPlate ? "characters" : undefined}
          onBlur={
            key === "identification" && kind === "vehicles"
              ? (event) => {
                  if (readOnly || draft.withoutPlate === true) return;
                  setPlateTouched(true);
                  if (!validPlate) return;
                  const plate = event.target.value.trim().toUpperCase().replace(/[\s-]/g, "");
                  if (/^[A-Z]{3}[0-9]{4}$/.test(plate))
                    set(key, `${plate.slice(0, 3)}-${plate.slice(3)}`);
                  else if (/^[A-Z]{3}[0-9][A-Z][0-9]{2}$/.test(plate)) set(key, plate);
                }
              : undefined
          }
          onChange={(e) => set(key, type === "number" ? Number(e.target.value) : e.target.value)}
        />
      )}
      {key === "identification" && plateInvalid && (
        <span id={plateErrorId} role="alert" className="text-xs text-red-600">
          {plateMessage}
        </span>
      )}
    </Field>
  );
  const select = (
    key: string,
    label: string,
    items: { id: string; name: string }[],
    disabled = false,
    required = true,
  ) =>
    ["integrationId", "customerId"].includes(key) ? (
      <TelemetryLookup
        kind={key === "integrationId" ? "integrations" : "customers"}
        label={label}
        value={String(draft[key] ?? "")}
        onChange={(id) => set(key, id)}
        required
        invalid={requiredAttempted && !String(draft[key] ?? "").trim()}
        disabled={readOnly || saving || disabled}
      />
    ) : (
      <Field label={required ? label + " *" : label}>
        <Select
          value={String(draft[key] ?? "")}
          required={required}
          aria-invalid={required && requiredAttempted && !String(draft[key] ?? "").trim()}
          disabled={readOnly || saving || disabled}
          onChange={(e) => set(key, e.target.value)}
        >
          {!required && <option value="">Selecione...</option>}
          {items.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name}
            </option>
          ))}
        </Select>
      </Field>
    );
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || readOnly) return;
    const requiredKeys =
      kind === "integrations"
        ? ["name", "provider", "mode"]
        : kind === "vehicles"
          ? ["identification", "customerId"]
          : ["name", "integrationId", "externalCode", "severity"];
    const requiredLabels: Record<string, string> = {
      name: "Nome",
      provider: "Plataforma",
      mode: "Forma de integração",
      identification: draft.withoutPlate === true ? "Nome" : "Placa",
      customerId: "Cliente",
      integrationId: "Plataforma de origem",
      externalCode: "Código na origem",
      severity: "Classificação",
    };
    const pendingFields = requiredKeys.filter((key) => !String(draft[key] ?? "").trim());
    if (pendingFields.length) {
      setRequiredAttempted(true);
      showRequiredFieldsToast(pendingFields.map((key) => requiredLabels[key]));
      setTab("general");
      return;
    }
    if (isPlate && !validPlate) {
      setPlateTouched(true);
      return;
    }
    setError("");
    setSaving(true);
    try {
      const payload = { ...draft };
      if (kind === "integrations") {
        delete payload.notes;
        if (draft.provider === "ssx") {
          const credentialKeys = [
            "username",
            "password",
            "hashCentral",
            "hashAuth",
            "clientIntegrationCodeBus",
          ];
          const supplied = credentialKeys.filter((key) => String(payload[key] ?? "").trim());
          if (
            supplied.length > 0 &&
            (!String(payload.username ?? "").trim() ||
              !String(payload.password ?? "").trim() ||
              !String(payload.hashAuth ?? "").trim())
          ) {
            setError(
              "Para salvar credenciais SSX, informe usuário, senha e HashAuth. Hashcentral é necessário quando o usuário não for um e-mail.",
            );
            return;
          }
          const credentials = Object.fromEntries(credentialKeys.map((key) => [key, payload[key]]));
          const configureCredentials = supplied.length > 0;
          for (const key of credentialKeys) delete payload[key];
          // These values are part of the shared form draft, but belong only to Getrak.
          // Leaving them in the SSX resource payload makes the strict backend catalog
          // reject the integration before its SSX credentials can be stored.
          delete payload.centralToken;
          delete payload.central;
          payload.baseUrl = "https://integration.systemsatx.com.br";
          payload.mode = "api";
          const saved = await api.save(kind, record?.id ?? null, record?.revision ?? 0, payload);
          if (configureCredentials)
            await api.saveSsxCredentials(
              saved.id,
              credentials as {
                username: string;
                password: string;
                hashCentral?: string;
                hashAuth: string;
                clientIntegrationCodeBus?: string;
              },
            );
          await onSaved();
          return;
        }
        const credentialKeys = ["centralToken", "username", "central", "password"];
        const supplied = credentialKeys.filter((key) => String(payload[key] ?? "").trim());
        if (supplied.length > 0 && supplied.length !== credentialKeys.length) {
          setError("Preencha todos os dados de autenticação Getrak ou deixe todos em branco.");
          return;
        }
        const credentials = Object.fromEntries(credentialKeys.map((key) => [key, payload[key]]));
        const configureCredentials = supplied.length === credentialKeys.length;
        if (!String(payload.timeZone ?? "").trim()) payload.timeZone = "America/Sao_Paulo";
        for (const key of credentialKeys) delete payload[key];
        const saved = await api.save(kind, record?.id ?? null, record?.revision ?? 0, payload);
        if (configureCredentials)
          await api.saveGetrakCredentials(
            saved.id,
            credentials as {
              centralToken: string;
              username: string;
              central: string;
              password: string;
            },
          );
        await onSaved();
        return;
      }
      if (kind === "vehicles") {
        delete payload.integrationId;
        delete payload.externalId;
      }
      await api.save(kind, record?.id ?? null, record?.revision ?? 0, payload);
      await onSaved();
    } catch (e) {
      setError(apiErrorMessageWithRequestId(e));
    } finally {
      setSaving(false);
    }
  };
  const play = () => {
    if (typeof window === "undefined") return;
    const Context = window.AudioContext;
    if (!Context) return;
    const context = new Context();
    const oscillator = context.createOscillator(),
      gain = context.createGain();
    oscillator.type = draft.sound === "urgent" ? "square" : "sine";
    oscillator.frequency.value = draft.sound === "bell" ? 880 : 660;
    gain.gain.value = (Number(draft.volume) / 100) * 0.15;
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.35);
    oscillator.onended = () => void context.close();
  };
  const testGetrakConnection = async () => {
    if (!record?.id || connectionTesting || saving) return;
    const credentials = {
      centralToken: String(draft.centralToken ?? "").trim(),
      username: String(draft.username ?? "").trim(),
      central: String(draft.central ?? "").trim(),
      password: String(draft.password ?? ""),
    };
    const supplied = Object.values(credentials).filter(Boolean).length;
    if (supplied > 0 && supplied !== 4) {
      setError(
        "Preencha todos os dados de autenticação Getrak ou deixe todos em branco para usar a credencial já salva.",
      );
      return;
    }
    const clientId = String(draft.clientId ?? "").trim(),
      vehicleId = String(draft.vehicleId ?? "").trim();
    if (Boolean(clientId) !== Boolean(vehicleId)) {
      setError(
        "Para filtrar a assinatura, informe os dois IDs Getrak ou deixe ambos vazios para testar todos os eventos autorizados.",
      );
      return;
    }
    setError("");
    setConnectionTesting(true);
    try {
      if (supplied === 4) await api.saveGetrakCredentials(record.id, credentials);
      await api.testGetrakConnection(record.id, { clientId, vehicleId });
      toast.success("Autenticação e assinatura SSE aceitas pela Getrak.");
      await onSaved();
    } catch (e) {
      setError(apiErrorMessageWithRequestId(e));
    } finally {
      setConnectionTesting(false);
    }
  };
  const removeGetrakCredentials = async () => {
    if (!record?.id || record.credentialConfigured !== true || saving || connectionTesting) return;
    if (
      !window.confirm(
        "Remover a credencial Getrak cifrada desta integração? O recebimento será pausado.",
      )
    )
      return;
    setError("");
    setConnectionTesting(true);
    try {
      await api.removeGetrakCredentials(record.id);
      setDraft((current) => ({
        ...current,
        centralToken: "",
        username: "",
        central: "",
        password: "",
      }));
      toast.success("Credencial Getrak removida.");
      await onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível remover a credencial Getrak.");
    } finally {
      setConnectionTesting(false);
    }
  };
  const toggleGetrakReceiving = async () => {
    if (!record?.id || saving || connectionTesting) return;
    setError("");
    setConnectionTesting(true);
    try {
      if (record.active === true) {
        await api.stopGetrakReceiving(record.id);
        toast.success("Recebimento Getrak pausado.");
      } else {
        await api.startGetrakReceiving(record.id);
        toast.success("Recebimento Getrak iniciado.");
      }
      await onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível alterar o recebimento Getrak.");
    } finally {
      setConnectionTesting(false);
    }
  };
  const saveSsxDraftCredentials = async () => {
    if (!record?.id) throw new Error("Salve a integração antes de configurar as credenciais SSX.");
    const credentials = {
      username: String(draft.username ?? "").trim(),
      password: String(draft.password ?? ""),
      hashCentral: String(draft.hashCentral ?? "").trim(),
      hashAuth: String(draft.hashAuth ?? "").trim(),
      clientIntegrationCodeBus: String(draft.clientIntegrationCodeBus ?? "").trim(),
    };
    const anySupplied = Object.values(credentials).some(Boolean);
    if (anySupplied) {
      if (!credentials.username || !credentials.password || !credentials.hashAuth)
        throw new Error(
          "Informe usuário, senha e HashAuth. Hashcentral é necessário quando o usuário não for um e-mail.",
        );
      await api.saveSsxCredentials(record.id, credentials);
      return true;
    }
    if (record.credentialConfigured !== true)
      throw new Error("Informe as credenciais SSX ou salve-as antes de testar.");
    return false;
  };
  const testSsxConnection = async () => {
    if (!record?.id || connectionTesting || saving) return;
    setError("");
    setConnectionTesting(true);
    try {
      await saveSsxDraftCredentials();
      const result = await api.testSsxConnection(record.id);
      toast.success(
        `Login SSX e consulta aceitos. Ocorrências retornadas: ${result.rowsObserved}.`,
      );
      await onSaved();
    } catch (e) {
      setError(
        e instanceof TrixusApiError && e.code === "SSX_LOGIN_UNREACHABLE"
          ? `O serviço SSX não pôde ser alcançado a partir do DEV. As credenciais foram localizadas e não foram rejeitadas; verifique a saída de rede/DNS do servidor.${e.requestId ? ` (requestId: ${e.requestId})` : ""}`
          : apiErrorMessageWithRequestId(e),
      );
    } finally {
      setConnectionTesting(false);
    }
  };
  const removeSsxCredentials = async () => {
    if (!record?.id || record.credentialConfigured !== true || saving || connectionTesting) return;
    if (
      !window.confirm(
        "Remover a credencial SSX cifrada desta integração? O recebimento será pausado.",
      )
    )
      return;
    setError("");
    setConnectionTesting(true);
    try {
      await api.removeSsxCredentials(record.id);
      setDraft((current) => ({
        ...current,
        username: "",
        password: "",
        hashCentral: "",
        hashAuth: "",
        clientIntegrationCodeBus: "",
      }));
      toast.success("Credencial SSX removida.");
      await onSaved();
    } catch (e) {
      setError(apiErrorMessageWithRequestId(e));
    } finally {
      setConnectionTesting(false);
    }
  };
  const toggleSsxReceiving = async () => {
    if (!record?.id || saving || connectionTesting) return;
    setError("");
    setConnectionTesting(true);
    try {
      if (record.active === true) {
        await api.stopSsxReceiving(record.id);
        toast.success("Recebimento SSX pausado.");
      } else {
        await api.startSsxReceiving(record.id);
        toast.success("Recebimento SSX iniciado.");
      }
      await onSaved();
    } catch (e) {
      setError(apiErrorMessageWithRequestId(e));
    } finally {
      setConnectionTesting(false);
    }
  };
  const Frame = inline ? InlineEditorFrame : Modal;
  const FieldsFrame = kind === "rules" ? Card : "div";
  return (
    <>
      <Frame
        open
        onClose={onClose}
        dismissible={!saving}
        title={`${readOnly ? "Visualizar" : record ? "Editar" : kind === "integrations" ? "Nova" : "Novo"} ${singular[kind]}`}
        size="xl"
        className={kind === "vehicles" ? "lg:!max-w-[57.6rem]" : undefined}
        footer={
          <div className="flex justify-end gap-2">
            <Button
              size="sm"
              data-registration-action
              variant="ghost"
              disabled={saving}
              onClick={onClose}
            >
              {readOnly ? "Fechar" : "Cancelar"}
            </Button>
            {!readOnly && (
              <Button
                size="sm"
                data-registration-action
                type="submit"
                form="telemetry-resource"
                disabled={saving}
              >
                {saving ? "Salvando..." : registrationSaveLabel(Boolean(record))}
              </Button>
            )}
          </div>
        }
      >
        <form
          id="telemetry-resource"
          onSubmit={(e) => void save(e)}
          className={inline ? "grid items-start gap-3 lg:grid-cols-2" : "space-y-5"}
        >
          {!inline && kind === "rules" && (
            <div role="tablist" className="flex gap-2 overflow-x-auto border-b border-border">
              {(kind === "rules"
                ? [
                    ["general", "Geral"],
                    ["sound", "Sonorização"],
                    ["communication", "Comunicação"],
                  ]
                : kind === "integrations"
                  ? [
                      ["general", "Geral"],
                      ["connection", "Conexão"],
                    ]
                  : [["general", "Geral"]]
              ).map(([id, label]) => (
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === id}
                  key={id}
                  onClick={() => setTab(id)}
                  className="whitespace-nowrap border-b-2 border-transparent px-4 py-2 text-sm aria-selected:border-primary aria-selected:text-primary"
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          {(kind === "integrations" || inline || tab === "general") && (
            <FieldsFrame
              className={`grid gap-3 ${kind === "vehicles" ? "grid-cols-2" : ""} sm:grid-cols-2`}
            >
              {kind === "vehicles" && (
                <div className="col-span-2 grid grid-cols-2 items-end gap-3 sm:grid-cols-2">
                  <div className="contents sm:grid sm:min-w-0 sm:grid-cols-[112px_minmax(0,1fr)] sm:items-center sm:gap-3">
                    <div className="relative col-span-2 flex items-center justify-center sm:col-span-1">
                      <button
                        ref={photoAnchor}
                        type="button"
                        aria-label="Opções da foto do veículo"
                        disabled={readOnly || saving}
                        className="relative h-28 w-28 overflow-hidden rounded-full border border-border"
                        onClick={() => setPhotoMenuOpen((v) => !v)}
                      >
                        <VehicleAvatar
                          record={record}
                          category={String(draft.category ?? "")}
                          preview={draft.photo as VehiclePhotoDraft}
                          size="lg"
                        />
                        {!readOnly && (
                          <span className="absolute inset-0 flex items-center justify-center bg-black/25 text-white opacity-0 transition hover:opacity-100">
                            <Camera className="h-8 w-8" />
                          </span>
                        )}
                      </button>
                      <ProfilePhotoMenu
                        open={photoMenuOpen}
                        anchorRef={photoAnchor}
                        onClose={() => setPhotoMenuOpen(false)}
                      >
                        <ProfilePhotoMenuButton
                          icon={<Camera className="h-4 w-4" />}
                          onClick={() => {
                            setPhotoMenuOpen(false);
                            setCameraOpen(true);
                          }}
                        >
                          Tirar foto
                        </ProfilePhotoMenuButton>
                        <ProfilePhotoMenuButton
                          icon={<Upload className="h-4 w-4" />}
                          onClick={() => {
                            setPhotoMenuOpen(false);
                            photoInput.current?.click();
                          }}
                        >
                          Carregar foto
                        </ProfilePhotoMenuButton>
                        {(draft.photo ||
                          (draft.photo === undefined && record?.hasPhoto === true)) && (
                          <ProfilePhotoMenuButton
                            icon={<Trash2 className="h-4 w-4" />}
                            onClick={() => {
                              set("photo", null);
                              setPhotoMenuOpen(false);
                            }}
                          >
                            Remover foto
                          </ProfilePhotoMenuButton>
                        )}
                      </ProfilePhotoMenu>
                      <input
                        ref={photoInput}
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        aria-label="Enviar foto do veículo"
                        disabled={readOnly || saving}
                        onChange={(event) => {
                          photoCrop.choose(event.target.files?.[0]);
                          event.target.value = "";
                        }}
                      />
                    </div>
                    <div className="contents sm:block sm:min-w-0 sm:space-y-3">
                      <label className="order-1 flex h-10 items-center gap-2">
                        <Switch
                          checked={draft.active === true}
                          disabled={readOnly || saving}
                          onCheckedChange={(value) => set("active", value)}
                        />
                        Ativo
                      </label>
                      <div className="order-2 min-w-0">
                        {input(
                          "identification",
                          draft.withoutPlate === true ? "Nome" : "Placa",
                          true,
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="contents sm:block sm:min-w-0 sm:space-y-3">
                    <div className="order-1 min-w-0">
                      <Field asLabel={false} label="Veículo sem placa">
                        <div className="flex h-10 items-center">
                          <Switch
                            aria-label="Veículo sem placa"
                            checked={draft.withoutPlate === true}
                            disabled={readOnly || saving}
                            onCheckedChange={(value) =>
                              setDraft((current) => ({
                                ...current,
                                withoutPlate: value,
                                identification: value
                                  ? String(current.identification ?? "").replace(/-/g, "")
                                  : current.identification,
                              }))
                            }
                          />
                        </div>
                      </Field>
                    </div>
                    <div className="order-2 min-w-0">
                      <Field label="Categoria">
                        <Select
                          value={String(draft.category ?? "")}
                          disabled={readOnly || saving}
                          onChange={(event) => set("category", event.target.value)}
                        >
                          <option value="">Selecione...</option>
                          {[
                            { id: "moto", name: "Moto" },
                            { id: "jetski", name: "Jetski" },
                            { id: "passeio", name: "Passeio" },
                            { id: "camionete", name: "Camionete" },
                            { id: "caminhao", name: "Caminhão" },
                          ].map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.name}
                            </option>
                          ))}
                        </Select>
                      </Field>
                    </div>
                  </div>
                </div>
              )}

              {kind !== "vehicles" && (
                <>
                  <h2 className="text-base font-semibold sm:col-span-2">
                    {kind === "rules" ? "Dados do evento" : "Dados gerais"}
                  </h2>
                  {input("name", kind === "rules" ? "Descrição do evento" : "Nome", true)}
                </>
              )}
              {kind === "integrations" ? (
                <>
                  {select(
                    "provider",
                    "Plataforma",
                    [
                      { id: "getrak", name: "Getrak" },
                      { id: "ssx", name: "System Sat / SSX" },
                    ],
                    Boolean(record),
                  )}
                </>
              ) : kind === "vehicles" ? (
                <>
                  <div className="min-w-0">
                    {select("customerId", "Cliente", references?.customers ?? [])}
                  </div>
                  {input("driver", "Motorista")}
                  {input("tracker", "Rastreador")}
                  {input("chassis", "Chassi")}
                  <div className="col-span-2 grid grid-cols-2 gap-3 sm:grid-cols-2">
                    <Field label="Plataforma de origem">
                      <Input
                        aria-label="Plataforma de origem"
                        value={String(
                          record?.integrationName ??
                            references?.integrations.find((item) => item.id === draft.integrationId)
                              ?.name ??
                            "",
                        )}
                        readOnly
                        disabled
                      />
                    </Field>
                    {input("externalId", "Identificador na origem", false, "text", true)}
                  </div>
                </>
              ) : (
                <>
                  {select(
                    "integrationId",
                    "Plataforma de origem",
                    references?.integrations ?? [],
                    Boolean(record),
                  )}
                  {input("externalCode", "Identificador na origem", true, "text", Boolean(record))}
                  {input("category", "Categoria")}
                  {select("severity", "Classificação", [
                    { id: "normal", name: "Normal" },
                    { id: "alert", name: "Alerta" },
                    { id: "urgent", name: "Urgente" },
                  ])}
                  {
                    <label className="flex items-center gap-2">
                      <Switch
                        checked={draft.active === true}
                        disabled={readOnly || saving}
                        onCheckedChange={(v) => set("active", v)}
                      />
                      Ativo
                    </label>
                  }
                </>
              )}
            </FieldsFrame>
          )}
          {kind === "integrations" && (
            <>
              {draft.provider === "getrak" ? (
                <div className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900 dark:bg-blue-950 dark:text-blue-100">
                  A integração Getrak usa autenticação OAuth e assinatura SSE no endereço oficial. A
                  credencial é cifrada e nunca volta na consulta. O teste abre uma assinatura
                  temporária e a encerra sem iniciar processamento contínuo.
                </div>
              ) : (
                <div className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900 dark:bg-blue-950 dark:text-blue-100">
                  A SSX autentica no serviço oficial e consulta ocorrências de regras por intervalo.
                  As credenciais ficam cifradas; “Testar conexão” valida o login e a consulta sem
                  iniciar recebimento contínuo.
                </div>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                {draft.provider === "ssx" ? (
                  <Field label="Forma de integração">
                    <Input value="API" disabled />
                  </Field>
                ) : (
                  select("mode", "Forma de integração", [
                    { id: "api", name: "API" },
                    { id: "webhook", name: "Webhook" },
                    { id: "scheduled", name: "Sincronização periódica" },
                  ])
                )}
                {input("intervalMinutes", "Intervalo de consulta (minutos)", true, "number")}
                {draft.provider === "getrak" ? (
                  <>
                    {input("centralToken", "Chave única da central", false, "password")}
                    {input("username", "Usuário integrador")}
                    {input("central", "Central Getrak")}
                    {input("password", "Senha do usuário", false, "password")}
                    {input("clientId", "ID do cliente Getrak (opcional)")}
                    {input("vehicleId", "ID do veículo Getrak (opcional)")}
                    {select(
                      "timeZone",
                      "Fuso horário da Getrak",
                      [
                        {
                          id: "America/Sao_Paulo",
                          name: "America/Sao_Paulo (Brasília e maior parte do Brasil)",
                        },
                        { id: "America/Manaus", name: "America/Manaus" },
                        { id: "America/Boa_Vista", name: "America/Boa_Vista" },
                        { id: "America/Porto_Velho", name: "America/Porto_Velho" },
                        { id: "America/Rio_Branco", name: "America/Rio_Branco" },
                        { id: "America/Eirunepe", name: "America/Eirunepe" },
                        { id: "America/Noronha", name: "America/Noronha" },
                        { id: "America/Belem", name: "America/Belem" },
                        { id: "America/Fortaleza", name: "America/Fortaleza" },
                        { id: "America/Recife", name: "America/Recife" },
                        { id: "America/Bahia", name: "America/Bahia" },
                        { id: "America/Araguaina", name: "America/Araguaina" },
                        { id: "America/Cuiaba", name: "America/Cuiaba" },
                        { id: "America/Campo_Grande", name: "America/Campo_Grande" },
                        { id: "UTC", name: "UTC" },
                      ],
                      false,
                      false,
                    )}
                    <p className="text-xs text-muted-foreground sm:col-span-2">
                      Deixe os dois IDs vazios para testar e receber todos os eventos liberados para
                      essa credencial Getrak. Para limitar o escopo, preencha ambos. Eventos de
                      veículos sem vínculo cadastrado no Trixus ficam isolados para conferência.
                    </p>
                    <p className="text-xs text-muted-foreground sm:col-span-2">
                      {record?.credentialConfigured === true
                        ? "Já existe uma credencial cifrada. Deixe os campos de autenticação vazios para mantê-la ou preencha os quatro para substituí-la."
                        : "As chaves podem ser cadastradas quando você iniciar os testes físicos. O servidor DEV também precisa da chave de cifragem configurada fora do banco."}
                    </p>
                    <p className="text-xs text-muted-foreground sm:col-span-2">
                      O fuso padrão é America/Sao_Paulo. Ele converte datas locais da Getrak sem
                      deslocamento UTC; horários inexistentes ou ambíguos são isolados para
                      conferência.
                    </p>
                  </>
                ) : (
                  <>
                    {record?.credentialConfigured === true && !editingSsxCredentials ? (
                      <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-100">
                        <span>
                          Credenciais SSX salvas e protegidas. Por segurança, os valores originais
                          não podem ser consultados; você pode testar a conexão com elas.
                        </span>
                        <Button
                          size="sm"
                          type="button"
                          variant="secondary"
                          disabled={readOnly || saving || connectionTesting}
                          onClick={() => setEditingSsxCredentials(true)}
                        >
                          Substituir credenciais
                        </Button>
                      </div>
                    ) : (
                      <>
                        {input("username", "Usuário SSX", false)}
                        {input("password", "Senha SSX", false, "password")}
                        {input(
                          "hashCentral",
                          "Hashcentral (se o usuário não for e-mail)",
                          false,
                          "password",
                        )}
                        {input("hashAuth", "HashAuth da integração", false, "password")}
                        {input(
                          "clientIntegrationCodeBus",
                          "Código de integração do cliente (opcional)",
                        )}
                        <p className="text-xs text-muted-foreground sm:col-span-2">
                          {record?.credentialConfigured === true
                            ? "Informe o conjunto novo completo para substituir o salvo. O ícone de olho mostra apenas o que você digitar agora; os dados anteriores permanecem protegidos e não são retornados."
                            : "Informe usuário, senha e HashAuth. O Hashcentral é exigido quando o usuário não é um e-mail; o código de integração é opcional. Os campos de segredo têm um ícone de olho para conferir o que foi digitado."}
                        </p>
                        {record?.credentialConfigured === true && (
                          <Button
                            className="sm:col-span-2 justify-self-start"
                            size="sm"
                            type="button"
                            variant="ghost"
                            disabled={saving || connectionTesting}
                            onClick={() => {
                              setDraft((current) => ({
                                ...current,
                                username: "",
                                password: "",
                                hashCentral: "",
                                hashAuth: "",
                                clientIntegrationCodeBus: "",
                              }));
                              setEditingSsxCredentials(false);
                            }}
                          >
                            Cancelar substituição
                          </Button>
                        )}
                      </>
                    )}
                    <p className="text-xs text-muted-foreground sm:col-span-2">
                      O teste consulta ocorrências a partir do momento do teste; ele não inicia o
                      recebimento contínuo.
                    </p>
                  </>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                {draft.provider === "getrak" ? (
                  <>
                    <Button
                      size="sm"
                      data-registration-action
                      type="button"
                      variant="secondary"
                      disabled={readOnly || !record?.id || saving || connectionTesting}
                      onClick={() => void testGetrakConnection()}
                    >
                      {connectionTesting ? "Testando..." : "Testar conexão"}
                    </Button>
                    <Button
                      size="sm"
                      data-registration-action
                      type="button"
                      variant={record?.active === true ? "secondary" : "primary"}
                      disabled={readOnly || !record?.id || saving || connectionTesting}
                      onClick={() => void toggleGetrakReceiving()}
                    >
                      {record?.active === true ? "Pausar recebimento" : "Iniciar recebimento"}
                    </Button>
                    {record?.credentialConfigured === true && (
                      <Button
                        size="sm"
                        data-registration-action
                        type="button"
                        variant="ghost"
                        disabled={readOnly || saving || connectionTesting}
                        onClick={() => void removeGetrakCredentials()}
                      >
                        Remover credencial
                      </Button>
                    )}
                  </>
                ) : (
                  <>
                    <Button
                      size="sm"
                      data-registration-action
                      type="button"
                      variant="secondary"
                      disabled={readOnly || !record?.id || saving || connectionTesting}
                      onClick={() => void testSsxConnection()}
                    >
                      {connectionTesting ? "Testando..." : "Testar conexão"}
                    </Button>
                    <Button
                      size="sm"
                      data-registration-action
                      type="button"
                      variant={record?.active === true ? "secondary" : "primary"}
                      disabled={
                        readOnly ||
                        !record?.id ||
                        record?.credentialConfigured !== true ||
                        saving ||
                        connectionTesting
                      }
                      onClick={() => void toggleSsxReceiving()}
                    >
                      {record?.active === true ? "Pausar recebimento" : "Iniciar recebimento"}
                    </Button>
                    {record?.credentialConfigured === true && (
                      <Button
                        size="sm"
                        data-registration-action
                        type="button"
                        variant="ghost"
                        disabled={readOnly || saving || connectionTesting}
                        onClick={() => void removeSsxCredentials()}
                      >
                        Remover credencial
                      </Button>
                    )}
                  </>
                )}
                <a
                  className="inline-flex items-center gap-1 text-sm text-primary"
                  href={
                    draft.provider === "ssx"
                      ? "https://integration.systemsatx.com.br/index.html?urls.primaryName=SSX_Tracking_Integration"
                      : "https://ajuda.getrak.com.br/hc/pt-br/articles/36703200138395-WebService"
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Documentação oficial
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </>
          )}
          {(inline || tab === "sound") && kind === "rules" && (
            <Card className="grid gap-3 sm:grid-cols-2">
              <h2 className="text-base font-semibold sm:col-span-2">Sonorização</h2>
              {select("sound", "Aviso sonoro", [
                { id: "off", name: "Sem som" },
                { id: "beep", name: "Beep" },
                { id: "bell", name: "Campainha" },
                { id: "urgent", name: "Urgente" },
              ])}
              {input("volume", "Volume (0 a 100)", true, "number")}
              {input(
                "repeatSeconds",
                "Repetição prevista (segundos; 0 sem repetição)",
                true,
                "number",
              )}
              <div className="flex items-end">
                <Button
                  size="sm"
                  data-registration-action
                  type="button"
                  variant="secondary"
                  onClick={play}
                  disabled={draft.sound === "off"}
                >
                  <Radio className="h-4 w-4" />
                  Ouvir prévia
                </Button>
              </div>
              <p className="text-xs text-muted-foreground sm:col-span-2">
                A prévia é acionada por você. O monitoramento sonoro automático depende da
                integração de eventos.
              </p>
            </Card>
          )}
          {(inline || tab === "communication") && kind === "rules" && (
            <Card className="space-y-3 lg:col-span-2">
              <h2 className="text-base font-semibold">Mensagens ao cliente e escalonamento</h2>
              <p className="rounded-xl bg-muted p-3 text-sm">
                Modelos preparados para uma etapa futura. Nenhuma mensagem, repetição ou ligação
                será enviada.
              </p>
              <Field label="Modelo de mensagem">
                <Textarea
                  rows={6}
                  disabled={readOnly || saving}
                  maxLength={2000}
                  value={String(draft.messageTemplate ?? "")}
                  onChange={(e) => set("messageTemplate", e.target.value)}
                />
              </Field>
              <p className="text-xs text-muted-foreground">
                Variáveis previstas: {"{{cliente}}, {{placa}}, {{evento}}, {{data_evento}}"}.
              </p>
              <Field label="Prazo previsto de resposta (minutos)">
                <NumberInput
                  min={1}
                  max={1440}
                  disabled={readOnly || saving}
                  value={String(draft.responseMinutes ?? "")}
                  onChange={(e) =>
                    set("responseMinutes", e.target.value ? Number(e.target.value) : null)
                  }
                />
              </Field>
              <div className="grid gap-3 lg:grid-cols-2">
                <section className="space-y-3">
                  <h3 className="text-sm font-semibold">Reforços previstos</h3>
                  {(draft.followups as { text: string; delayMinutes: number }[]).map(
                    (item, index) => (
                      <Card key={index}>
                        <div className="flex items-center justify-between">
                          <h4 className="font-medium">{index + 2}ª mensagem</h4>
                          {!readOnly && (
                            <Button
                              data-registration-action
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() =>
                                set(
                                  "followups",
                                  (draft.followups as unknown[]).filter((_, i) => i !== index),
                                )
                              }
                            >
                              Remover
                            </Button>
                          )}
                        </div>
                        <Textarea
                          aria-label={`Texto da ${index + 2}ª mensagem`}
                          disabled={readOnly || saving}
                          value={item.text}
                          maxLength={2000}
                          onChange={(e) =>
                            set(
                              "followups",
                              (draft.followups as unknown[]).map((x, i) =>
                                i === index ? { ...item, text: e.target.value } : x,
                              ),
                            )
                          }
                        />
                        <Field label="Intervalo (minutos) *">
                          <NumberInput
                            min={1}
                            max={1440}
                            required
                            disabled={readOnly || saving}
                            value={item.delayMinutes || ""}
                            onChange={(e) =>
                              set(
                                "followups",
                                (draft.followups as unknown[]).map((x, i) =>
                                  i === index
                                    ? { ...item, delayMinutes: Number(e.target.value) }
                                    : x,
                                ),
                              )
                            }
                          />
                        </Field>
                      </Card>
                    ),
                  )}
                  {!readOnly && (draft.followups as unknown[]).length < 2 && (
                    <Button
                      size="sm"
                      data-registration-action
                      type="button"
                      variant="secondary"
                      onClick={() =>
                        set("followups", [
                          ...(draft.followups as unknown[]),
                          { text: "", delayMinutes: 0 },
                        ])
                      }
                    >
                      <Plus className="h-4 w-4" />
                      Adicionar mensagem
                    </Button>
                  )}
                </section>
                <section className="space-y-3">
                  <h3 className="text-sm font-semibold">Escalonamento previsto</h3>
                  {(
                    draft.escalation as { afterMinutes: number; attempts: number; target: string }[]
                  ).map((item, index) => (
                    <Card key={index}>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <Field label="Após (minutos) *">
                          <NumberInput
                            required
                            min={1}
                            max={1440}
                            disabled={readOnly || saving}
                            value={item.afterMinutes || ""}
                            onChange={(e) =>
                              set(
                                "escalation",
                                (draft.escalation as unknown[]).map((x, i) =>
                                  i === index
                                    ? { ...item, afterMinutes: Number(e.target.value) }
                                    : x,
                                ),
                              )
                            }
                          />
                        </Field>
                        <Field label="Tentativas previstas *">
                          <NumberInput
                            required
                            min={1}
                            max={3}
                            disabled={readOnly || saving}
                            value={item.attempts}
                            onChange={(e) =>
                              set(
                                "escalation",
                                (draft.escalation as unknown[]).map((x, i) =>
                                  i === index ? { ...item, attempts: Number(e.target.value) } : x,
                                ),
                              )
                            }
                          />
                        </Field>
                        <Field label="Destino">
                          <Select
                            disabled={readOnly || saving}
                            value={item.target}
                            onChange={(e) =>
                              set(
                                "escalation",
                                (draft.escalation as unknown[]).map((x, i) =>
                                  i === index ? { ...item, target: e.target.value } : x,
                                ),
                              )
                            }
                          >
                            <option value="support">Suporte</option>
                            <option value="supervisor">Supervisor</option>
                          </Select>
                        </Field>
                        {!readOnly && (
                          <Button
                            size="sm"
                            data-registration-action
                            type="button"
                            variant="ghost"
                            onClick={() =>
                              set(
                                "escalation",
                                (draft.escalation as unknown[]).filter((_, i) => i !== index),
                              )
                            }
                          >
                            Remover etapa
                          </Button>
                        )}
                      </div>
                    </Card>
                  ))}
                  {!readOnly && (draft.escalation as unknown[]).length < 5 && (
                    <Button
                      size="sm"
                      data-registration-action
                      type="button"
                      variant="secondary"
                      onClick={() =>
                        set("escalation", [
                          ...(draft.escalation as unknown[]),
                          { afterMinutes: 0, attempts: 1, target: "support" },
                        ])
                      }
                    >
                      <Plus className="h-4 w-4" />
                      Adicionar etapa
                    </Button>
                  )}
                </section>
              </div>
              <label className="flex items-center gap-2">
                <Switch checked={false} disabled />
                Comunicação automática indisponível
              </label>
            </Card>
          )}
        </form>
      </Frame>
      {photoCrop.dialog}
      {kind === "vehicles" && (
        <ProfileCameraModal
          open={cameraOpen}
          facingMode="environment"
          onClose={() => setCameraOpen(false)}
          onCapture={(data) => {
            setCameraOpen(false);
            photoCrop.choose(data);
          }}
        />
      )}
    </>
  );
}

function InlineEditorFrame({
  title,
  children,
  footer,
}: {
  title: string;
  children: React.ReactNode;
  footer: React.ReactNode;
  [key: string]: unknown;
}) {
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
            {title} de telemetria
          </h1>
          <p data-screen-subtitle="description" className="mt-1 text-sm text-muted-foreground">
            Classificação, sonorização e modelos de comunicação.
          </p>
        </div>
        {footer}
      </div>
      {children}
    </div>
  );
}
