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
      const first = await api.resources(kind, "", 1, signal, 100);
      const items = [...first.items];
      for (let next = 2; next <= Math.ceil(first.total / 100); next++) {
        signal.throwIfAborted();
        const result = await api.resources(kind, "", next, signal, 100);
        items.push(...result.items);
      }
      return { ...first, items: [...new Map(items.map((item) => [item.id, item])).values()] };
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
                    <>
                      <span className="inline-flex rounded-full bg-amber-50 px-2 py-1 text-xs text-amber-800 dark:bg-amber-950 dark:text-amber-200">
                        Conexão preparada · API não implementada
                      </span>
                      <p className="text-muted-foreground">Última sincronização: não realizada</p>
                    </>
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
      ? { name: "", provider: "getrak", mode: "api", baseUrl: "", intervalMinutes: 60 }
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
      Object.keys(defaults).map((k) => [k, initialData?.[k] ?? record?.[k] ?? defaults[k]]),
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
      <Input
        type={type}
        required={required}
        value={String(draft[key] ?? "")}
        disabled={readOnly || disabled || saving}
        maxLength={
          key === "chassis" ? 30 : key === "identification" && draft.withoutPlate !== true ? 8 : 191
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
      <Field label={label + " *"}>
        <Select
          value={String(draft[key] ?? "")}
          required
          aria-invalid={requiredAttempted && !String(draft[key] ?? "").trim()}
          disabled={readOnly || saving || disabled}
          onChange={(e) => set(key, e.target.value)}
        >
          <option value="">Selecione...</option>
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
      if (kind === "integrations") delete payload.notes;
      if (kind === "vehicles") {
        delete payload.integrationId;
        delete payload.externalId;
      }
      await api.save(kind, record?.id ?? null, record?.revision ?? 0, payload);
      await onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível salvar.");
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
                  {select("provider", "Plataforma", [
                    { id: "getrak", name: "Getrak" },
                    { id: "ssx", name: "System Sat / SSX" },
                  ])}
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
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
                A configuração pode ser salva. A conexão, a autenticação e a sincronização externas
                ainda não estão implementadas.
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {select("mode", "Forma de integração", [
                  { id: "api", name: "API" },
                  { id: "webhook", name: "Webhook" },
                  { id: "scheduled", name: "Sincronização periódica" },
                ])}
                {input("intervalMinutes", "Intervalo previsto (minutos)", true, "number")}
                {input("baseUrl", "URL base HTTPS")}
                <Field label="Chave da API">
                  <Input
                    disabled
                    type="password"
                    autoComplete="off"
                    placeholder="Disponível após implementação da API"
                  />
                </Field>
                <Field label="Usuário integrador">
                  <Input disabled placeholder="Disponível após implementação da API" />
                </Field>
                <Field label="Segredo / token">
                  <Input
                    disabled
                    type="password"
                    autoComplete="off"
                    placeholder="Nenhuma credencial armazenada"
                  />
                </Field>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  size="sm"
                  data-registration-action
                  type="button"
                  variant="secondary"
                  disabled
                >
                  Testar conexão
                </Button>
                <a
                  className="inline-flex items-center gap-1 text-sm text-primary"
                  href={
                    draft.provider === "ssx"
                      ? "https://integration.systemsatx.com.br/index.html?urls.primaryName=SSX_Administration_Integration"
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
                <Input
                  type="number"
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
                          <Input
                            type="number"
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
                          <Input
                            required
                            type="number"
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
                          <Input
                            required
                            type="number"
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
