import { matchesSearch as searchTextMatches } from "@/lib/search-text";
import { RecordActionGroup } from "@/components/trixus-library/record-action-group";
import { ReadonlySection, ReadonlyRecordModal } from "@/components/trixus-library";
import {
  DepartmentRoutingEditor,
  DepartmentRoutingFields,
  type DepartmentRoutingConfiguration,
} from "./department-routing-editor";
import { useTenantEntitlements } from "@/hooks/use-tenant-entitlements";
import { RecordStatusFilter } from "@/components/record-status-filter";
import { matchesRecordStatus, type RecordStatusFilterValue } from "@/lib/record-status-filter";
import { ConfirmationWarning } from "@/components/trixus-library/confirmation-warning";
import { RecordCard } from "@/components/trixus-library";
import { RecordAction } from "@/components/trixus-library";
import { RefreshContent, useManualRefresh } from "@/components/trixus-library";
import { FilterGrid } from "@/components/trixus-library";
import { recordCountLabel } from "@/lib/record-count-label";
import { registrationSaveLabel } from "@/lib/registration-button";
import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Plus,
  Pencil,
  Copy,
  Check,
  AlertTriangle,
  ChevronDown,
  X,
  Trash2,
  Clock3,
  Shuffle,
  Eye,
  Info,
} from "lucide-react";
import { toast } from "sonner";
import { AppShell, PageContainer } from "@/components/app-shell";
import {
  SectionHeader,
  Card,
  Badge,
  Button,
  Field,
  Input,
  Textarea,
  SearchInput,
  InstanceFilterSelect,
  Select,
} from "@/components/trixus-library";
import { Modal } from "@/components/trixus-library";
import { Switch } from "@/components/ui/switch";
import { useDisclosure } from "@/hooks/use-disclosure";
import { num } from "@/lib/format";
import {
  organizationApi,
  type ApiDepartment,
  type DepartmentIcon as DepartmentIconName,
  type ApiMessagingConnection,
} from "@/lib/trixus-api";
import { sortByOptionLabel } from "@/lib/sort-options";
import { usePresentedSession as useSession } from "@/lib/unified-session-runtime";
import { requiredFieldClassName, showRequiredFieldsToast } from "@/lib/required-fields";
import { DepartmentIcon, DepartmentIconSelect } from "@/components/department-icon";
import { DeletionConfirmDialog } from "@/components/trixus-library";
import { GreetingMessageEditor } from "@/components/greeting-message-editor";
import {
  CONNECTION_MESSAGE_VARIABLES,
  mergeMessageVariables,
} from "@/lib/message-variable-options";

// Stable empty snapshot while the authenticated session is loading.
const EMPTY_PERMISSIONS: string[] = [];

export type DepartamentoFormData = {
  routing?: Pick<
    DepartmentRoutingConfiguration,
    "mode" | "onlineOnly" | "participantIds" | "version"
  >;
  name?: string;
  description?: string | null;
  color?: string;
  icon?: DepartmentIconName;
  active?: boolean;
  inactivityClosureEnabled?: boolean;
  inactivityTimeoutMinutes?: number | null;
  inactivityClosureMessage?: string | null;
};

type DepartmentDeactivationPreview = Awaited<
  ReturnType<typeof organizationApi.departmentDeactivationPreview>
>;

function normalizeDepartmentName(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase("pt-BR");
}

function duplicateDepartmentName(name: string, departments: ApiDepartment[]) {
  const existingNames = new Set(
    departments.map((department) => normalizeDepartmentName(department.name)),
  );
  let duplicateName = `${name} - Cópia`;
  let count = 2;
  while (existingNames.has(normalizeDepartmentName(duplicateName))) {
    duplicateName = `${name} - Cópia (${count++})`;
  }
  return duplicateName;
}

function departmentWithLogFallback(department: ApiDepartment, previous?: ApiDepartment | null) {
  const now = new Date().toISOString();
  return {
    ...department,
    createdAt: department.createdAt ?? previous?.createdAt ?? now,
    updatedAt: department.updatedAt ?? now,
  };
}

export function Page() {
  const manualRefresh = useManualRefresh();
  const qc = useQueryClient();
  const permissions = useSession((state) => state.user?.permissions) ?? EMPTY_PERMISSIONS;
  const canCreate = permissions.includes("departments.create");
  const canUpdate = permissions.includes("departments.update");
  const canDelete = permissions.includes("departments.delete");
  const canRead = permissions.includes("departments.read");
  const [editing, setEditing] = React.useState<ApiDepartment | null>(null);
  const [viewing, setViewing] = React.useState<ApiDepartment | null>(null);
  const [duplicating, setDuplicating] = React.useState<ApiDepartment | null>(null);
  const [deleting, setDeleting] = React.useState<ApiDepartment | null>(null);
  const [pendingDeactivation, setPendingDeactivation] = React.useState<{
    department: ApiDepartment;
    preview: DepartmentDeactivationPreview;
  } | null>(null);
  const [migrationTargets, setMigrationTargets] = React.useState<Record<string, string>>({});
  const [query, setQuery] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<RecordStatusFilterValue>("all");
  const [inactivityFilter, setInactivityFilter] = React.useState("");
  const hasFilters = Boolean(query.trim() || inactivityFilter || statusFilter !== "all");
  const clearFilters = () => {
    setQuery("");
    setInactivityFilter("");
    setStatusFilter("all");
  };
  const novo = useDisclosure();

  const {
    data: departamentos = [],
    isLoading,
    isError,
    isFetching,
    refetch: refetchDepartments,
  } = useQuery({
    queryKey: ["trixus", "departments"],
    queryFn: () =>
      organizationApi.listDepartmentsByConnection({
        status: "all",
      }),
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
  });
  const { data: connectionOptions = [] } = useQuery({
    queryKey: ["trixus", "department-connection-options"],
    queryFn: organizationApi.departmentConnectionOptions,
    enabled: !!pendingDeactivation,
  });
  const save = useMutation({
    mutationFn: (payload: { id?: string; data: DepartamentoFormData }) =>
      payload.id
        ? organizationApi.updateDepartment(payload.id, payload.data)
        : organizationApi.createDepartment({
            name: payload.data.name ?? "",
            routing: payload.data.routing,
            description: payload.data.description,
            color: payload.data.color,
            icon: payload.data.icon,
            inactivityClosureEnabled: payload.data.inactivityClosureEnabled,
            inactivityTimeoutMinutes: payload.data.inactivityTimeoutMinutes,
            inactivityClosureMessage: payload.data.inactivityClosureMessage,
          }),
    onSuccess: (data, vars) => {
      const previous = vars.id ? editing : null;
      const savedDepartment = departmentWithLogFallback(data, previous);
      qc.setQueryData<ApiDepartment[]>(["trixus", "departments"], (current = []) => {
        if (vars.id) {
          return current.map((department) =>
            department.id === savedDepartment.id
              ? departmentWithLogFallback(savedDepartment, department)
              : department,
          );
        }
        return [savedDepartment, ...current];
      });
      qc.invalidateQueries({ queryKey: ["trixus", "departments"] });
      qc.invalidateQueries({ queryKey: ["trixus", "role-scope-options"] });
      toast.success(vars.id ? "Departamento atualizado" : "Departamento criado");
      novo.hide();
      setEditing(null);
      setDuplicating(null);
    },
    onError: (error) => toast.error((error as Error).message),
  });

  const deactivate = useMutation({
    mutationFn: (payload: {
      id: string;
      targets: Array<{ connectionId: string | null; departmentId: string }>;
    }) => organizationApi.deactivateDepartment(payload.id, payload.targets),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["trixus", "departments"] });
      qc.invalidateQueries({ queryKey: ["trixus", "role-scope-options"] });
      toast.success("Departamento inativado");
      setPendingDeactivation(null);
      setMigrationTargets({});
      setEditing(null);
    },
    onError: (error) => toast.error((error as Error).message),
  });

  const submitDepartment = async (data: DepartamentoFormData) => {
    if (!editing || !editing.active || data.active !== false) {
      save.mutate({ id: editing?.id, data });
      return;
    }
    try {
      const changes = { ...data };
      delete changes.active;
      await organizationApi.updateDepartment(editing.id, changes);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["trixus", "departments"] }),
        qc.invalidateQueries({ queryKey: ["trixus", "role-scope-options"] }),
      ]);
      const preview = await organizationApi.departmentDeactivationPreview(editing.id);
      if (preview.openConversationCount === 0) {
        deactivate.mutate({ id: editing.id, targets: [] });
        return;
      }
      setMigrationTargets({});
      setPendingDeactivation({ department: editing, preview });
    } catch (error) {
      toast.error((error as Error).message);
    }
  };

  const filtered = sortByOptionLabel(departamentos, (department) => department.name).filter((d) => {
    if (!matchesRecordStatus(d.active, statusFilter)) return false;
    if (inactivityFilter && Boolean(d.inactivityClosureEnabled) !== (inactivityFilter === "yes"))
      return false;
    if (
      query &&
      !searchTextMatches((d.name + " " + (d.description ?? "")).toLowerCase(), query.toLowerCase())
    )
      return false;
    return true;
  });

  return (
    <AppShell>
      <PageContainer>
        <SectionHeader
          title="Departamentos"
          subtitle={recordCountLabel(departamentos.length)}
          actions={
            <div className="flex justify-end gap-2">
              {canCreate && (
                <Button variant="primary" size="sm" onClick={novo.show}>
                  <Plus className="h-3.5 w-3.5" /> Criar Departamento
                </Button>
              )}
            </div>
          }
        />

        <Card className="mb-3 p-4">
          <FilterGrid
            clearFilters={{ active: hasFilters, onClear: clearFilters }}
            className="grid grid-cols-2 gap-3 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto]"
          >
            <div className="col-span-2 md:col-span-1">
              <Field label="Busca">
                <SearchInput
                  value={query}
                  onChange={setQuery}
                  placeholder="Buscar departamento..."
                />
              </Field>
            </div>
            <Field label="Encerra por inatividade">
              <Select
                value={inactivityFilter}
                onChange={(event) => setInactivityFilter(event.target.value)}
              >
                <option value="">Todos</option>
                <option value="yes">Sim</option>
                <option value="no">Não</option>
              </Select>
            </Field>
            <RecordStatusFilter allLabel="Todos" value={statusFilter} onChange={setStatusFilter} />
          </FilterGrid>
        </Card>

        <RefreshContent refreshing={manualRefresh.refreshing}>
          {isLoading ? (
            <Card className="p-8 text-center text-sm text-muted-foreground">Carregando...</Card>
          ) : isError ? (
            <Card className="p-8 text-center text-sm text-destructive">
              Não foi possível carregar departamentos.
            </Card>
          ) : (
            <div className="grid gap-3 md:grid-cols-3 2xl:grid-cols-4">
              {filtered.map((d) => (
                <RecordCard
                  key={d.id}
                  className="flex min-h-[148px] flex-col p-4 transition hover:border-primary/35 hover:bg-surface-1"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <div
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-white"
                      style={{ background: d.color }}
                    >
                      <DepartmentIcon icon={d.icon} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">{d.name}</p>
                      {d.description?.trim() && (
                        <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                          {d.description.trim()}
                        </p>
                      )}
                      {d.inactivityClosureEnabled && d.inactivityTimeoutMinutes && (
                        <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                          <Clock3 className="h-3.5 w-3.5 shrink-0 text-primary" />
                          <span>
                            Encerramento por inatividade: {d.inactivityTimeoutMinutes}{" "}
                            {d.inactivityTimeoutMinutes === 1 ? "minuto" : "minutos"}
                          </span>
                        </p>
                      )}
                    </div>
                    <div className="ml-auto shrink-0 self-start">
                      <Badge tone={d.active ? "success" : "destructive"}>
                        {d.active ? "Ativo" : "Inativo"}
                      </Badge>
                    </div>
                  </div>
                  {(canRead || canCreate || canUpdate || canDelete) && (
                    <div
                      data-record-actions
                      className="mt-auto flex min-h-11 items-end justify-end border-t border-border pt-3"
                    >
                      <RecordActionGroup>
                        <div className="flex shrink-0 gap-1.5">
                          {canRead && (
                            <RecordAction
                              label="Visualizar departamento"
                              title="Visualizar departamento"
                              ariaLabel={`Visualizar departamento ${d.name}`}
                              onClick={() => setViewing(d)}
                              icon={<Eye />}
                              success
                            />
                          )}
                          {canCreate && (
                            <RecordAction
                              label="Duplicar departamento"
                              title="Duplicar departamento"
                              ariaLabel={`Duplicar departamento ${d.name}`}
                              onClick={() => setDuplicating(d)}
                              icon={<Copy />}
                            />
                          )}
                          {canUpdate && (
                            <RecordAction
                              label="Editar departamento"
                              title="Editar departamento"
                              ariaLabel={`Editar departamento ${d.name}`}
                              onClick={() => setEditing(d)}
                              icon={<Pencil />}
                            />
                          )}
                          {canDelete && (
                            <RecordAction
                              label="Excluir departamento"
                              title="Excluir departamento"
                              ariaLabel={`Excluir departamento ${d.name}`}
                              onClick={() => setDeleting(d)}
                              icon={<Trash2 />}
                              danger
                            />
                          )}
                        </div>
                      </RecordActionGroup>
                    </div>
                  )}
                </RecordCard>
              ))}
              {filtered.length === 0 && (
                <Card className="col-span-full p-8 text-center text-sm text-muted-foreground">
                  Nenhum resultado.
                </Card>
              )}
            </div>
          )}
        </RefreshContent>
        {canCreate && (
          <DepartamentoForm
            open={novo.open}
            departments={departamentos}
            onClose={novo.hide}
            onSubmit={(data) => save.mutate({ data })}
          />
        )}
        {canCreate && (
          <DepartamentoForm
            open={!!duplicating}
            initial={duplicating ?? undefined}
            clone
            departments={departamentos}
            onClose={() => setDuplicating(null)}
            onSubmit={(data) => save.mutate({ data })}
          />
        )}
        {canUpdate && (
          <DepartamentoForm
            open={!!editing}
            initial={editing ?? undefined}
            departments={departamentos}
            onClose={() => setEditing(null)}
            onSubmit={(data) => void submitDepartment(data)}
          />
        )}
        {canRead && (
          <DepartamentoForm
            open={!!viewing}
            initial={viewing ?? undefined}
            readOnly
            departments={departamentos}
            onClose={() => setViewing(null)}
          />
        )}
        <DepartmentDeactivationModal
          value={pendingDeactivation}
          connectionOptions={connectionOptions}
          targets={migrationTargets}
          busy={deactivate.isPending}
          onTargetChange={(connectionId, departmentId) =>
            setMigrationTargets((current) => ({ ...current, [connectionId ?? ""]: departmentId }))
          }
          onClose={() => {
            setPendingDeactivation(null);
            setMigrationTargets({});
          }}
          onConfirm={() => {
            if (!pendingDeactivation) return;
            deactivate.mutate({
              id: pendingDeactivation.department.id,
              targets: pendingDeactivation.preview.groups.map((group) => ({
                connectionId: group.connectionId,
                departmentId: migrationTargets[group.connectionId ?? ""],
              })),
            });
          }}
        />
        <DeletionConfirmDialog
          open={!!deleting}
          resourceKey={`department:${deleting?.id ?? "none"}`}
          onOpenChange={(open) => {
            if (!open) setDeleting(null);
          }}
          loadImpact={(signal) => {
            if (!deleting) return Promise.reject(new Error("Departamento não selecionado."));
            return organizationApi.departmentDeletionPreview(deleting.id, signal);
          }}
          onConfirm={({ snapshotToken, signal }) => {
            if (!deleting) return Promise.reject(new Error("Departamento não selecionado."));
            return organizationApi.deleteDepartment(deleting.id, snapshotToken, signal);
          }}
          onDeleted={() => {
            setDeleting(null);
            void Promise.all([
              qc.invalidateQueries({ queryKey: ["trixus", "departments"] }),
              qc.invalidateQueries({ queryKey: ["trixus", "role-scope-options"] }),
              qc.invalidateQueries({ queryKey: ["tickets"] }),
            ]);
          }}
          formatError={(error) => (error as Error).message}
        />
      </PageContainer>
    </AppShell>
  );
}

export function DepartamentoForm({
  open,
  onClose,
  onSubmit,
  initial,
  clone = false,
  readOnly = false,
  departments,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit?: (data: DepartamentoFormData) => void;
  initial?: ApiDepartment;
  clone?: boolean;
  readOnly?: boolean;
  departments: ApiDepartment[];
}) {
  const [form, setForm] = React.useState<DepartamentoFormData>({});
  const [activeTab, setActiveTab] = React.useState("general");
  const entitlements = useTenantEntitlements(open);
  const hasRouting = entitlements.data?.features.chat === true;
  const existingRouting = Boolean(initial && !clone);
  const saveRoutingRef = React.useRef<(() => Promise<void>) | null>(null);
  const registerRoutingSave = React.useCallback((save: (() => Promise<void>) | null) => {
    saveRoutingRef.current = save;
  }, []);
  const [routingDraft, setRoutingDraft] = React.useState<DepartmentRoutingConfiguration | null>(
    null,
  );
  const [routingTouched, setRoutingTouched] = React.useState(false);
  React.useEffect(() => {
    if (open) {
      setRoutingDraft({
        mode: "free",
        onlineOnly: false,
        participantIds: [],
        version: 0,
        cursorMembershipId: null,
        members: [],
      });
      setRoutingTouched(false);
    }
  }, [open, initial?.id, clone]);
  const updateRoutingDraft: React.Dispatch<
    React.SetStateAction<DepartmentRoutingConfiguration | null>
  > = (value) => {
    setRoutingTouched(true);
    setRoutingDraft(value);
  };
  React.useEffect(() => {
    if (open) setActiveTab("general");
  }, [open]);
  const [error, setError] = React.useState("");
  const [inactivityErrors, setInactivityErrors] = React.useState({
    timeout: false,
    message: false,
  });
  const duplicateNameError = (name: string) => {
    const normalizedName = normalizeDepartmentName(name);
    if (!normalizedName) return "";
    return departments.some(
      (department) =>
        department.id !== (initial && !clone ? initial.id : undefined) &&
        normalizeDepartmentName(department.name) === normalizedName,
    )
      ? "Já existe um departamento com este nome."
      : "";
  };
  React.useEffect(() => {
    setForm(
      initial
        ? {
            name: clone ? duplicateDepartmentName(initial.name, departments) : initial.name,
            description: initial.description,
            color: initial.color,
            icon: initial.icon,
            active: clone ? true : initial.active,
            inactivityClosureEnabled: initial.inactivityClosureEnabled,
            inactivityTimeoutMinutes: initial.inactivityTimeoutMinutes,
            inactivityClosureMessage: initial.inactivityClosureMessage,
          }
        : {
            color: "#3B82F6",
            icon: "department",
            active: true,
            inactivityClosureEnabled: false,
          },
    );
    setError("");
    setInactivityErrors({ timeout: false, message: false });
  }, [clone, departments, initial, open]);

  const submit = async () => {
    if (readOnly || !onSubmit) return;
    const requiredFields: string[] = [];
    if (!form.name || form.name.trim().length < 2) {
      setError("Informe o nome.");
      requiredFields.push("Nome");
    }
    const duplicateError = form.name ? duplicateNameError(form.name) : "";
    if (duplicateError) {
      setError(duplicateError);
    }
    const timeoutMissing = Boolean(form.inactivityClosureEnabled && !form.inactivityTimeoutMinutes);
    const messageMissing = Boolean(
      form.inactivityClosureEnabled && !form.inactivityClosureMessage?.trim(),
    );
    setInactivityErrors({ timeout: timeoutMissing, message: messageMissing });
    if (timeoutMissing) requiredFields.push("Tempo sem resposta do cliente");
    if (messageMissing) requiredFields.push("Mensagem");
    if (requiredFields.length) {
      showRequiredFieldsToast(requiredFields);
      return;
    }
    if (duplicateError) return;
    setInactivityErrors({ timeout: false, message: false });
    try {
      if (existingRouting && hasRouting) await saveRoutingRef.current?.();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Não foi possível salvar a distribuição.");
      return;
    }
    onSubmit({
      ...form,
      color: completeHexColor(form.color),
      ...(!existingRouting && hasRouting && routingTouched && routingDraft
        ? {
            routing: {
              mode: routingDraft.mode,
              onlineOnly: routingDraft.onlineOnly,
              participantIds: routingDraft.participantIds,
              version: 0,
            },
          }
        : {}),
    });
  };

  if (readOnly)
    return (
      <ReadonlyRecordModal
        open={open}
        onClose={onClose}
        title="Visualizar Departamento"
        createdAt={initial?.createdAt}
        updatedAt={initial?.updatedAt}
      >
        <ReadonlySection
          title="Dados gerais"
          rows={[
            ["Situação", form.active !== false ? "Ativo" : "Inativo"],
            ["Nome", form.name || "-"],
            ["Cor", form.color || "-"],
            ["Ícone", form.icon || "-"],
            ["Nota", form.description || "-"],
          ]}
        />
        <ReadonlySection
          title="Encerramento por inatividade"
          rows={[
            ["Situação", form.inactivityClosureEnabled ? "Ativado" : "Desativado"],
            ...(form.inactivityClosureEnabled
              ? [
                  ["Tempo sem resposta", `${form.inactivityTimeoutMinutes ?? "-"} minutos`],
                  [
                    "Mensagem",
                    <span className="whitespace-pre-wrap">
                      {form.inactivityClosureMessage || "-"}
                    </span>,
                  ],
                ]
              : []),
          ]}
        />
        {hasRouting && initial && <DepartmentRoutingEditor departmentId={initial.id} readOnly />}
      </ReadonlyRecordModal>
    );
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        readOnly
          ? "Visualizar Departamento"
          : initial && !clone
            ? "Editar Departamento"
            : clone
              ? "Duplicar Departamento"
              : "Novo Departamento"
      }
      size={hasRouting ? "lg" : "md"}
      className={hasRouting ? "sm:!max-w-[50.4rem]" : "sm:!max-w-[33.6rem]"}
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          <EntityFormLog
            show={!!initial && !clone}
            createdAt={initial?.createdAt}
            updatedAt={initial?.updatedAt}
          />
          <div className="flex shrink-0 items-center gap-2">
            <Button variant="ghost" size="sm" onClick={onClose}>
              {readOnly ? "Fechar" : "Cancelar"}
            </Button>
            {!readOnly && (
              <Button variant="primary" size="sm" className="save-action-button" onClick={submit}>
                {registrationSaveLabel(Boolean(initial) && !clone)}
              </Button>
            )}
          </div>
        </div>
      }
    >
      {hasRouting && (
        <div
          role="tablist"
          aria-label="Configurações do departamento"
          className="mb-4 flex gap-1 border-b border-border"
        >
          {[
            { id: "general", label: "Geral" },
            { id: "configuration", label: "Configuração" },
          ].map((tab) => (
            <button
              type="button"
              key={tab.id}
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`border-b-2 px-4 py-2 text-sm ${activeTab === tab.id ? "border-primary text-primary" : "border-transparent text-text-muted"}`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      )}
      {hasRouting && (
        <section
          hidden={activeTab !== "configuration"}
          aria-label="Distribuição"
          className="mb-4 space-y-3 rounded-xl border border-border p-3"
        >
          <div className="flex items-center gap-2 font-semibold text-text-primary">
            <Shuffle className="h-5 w-5 text-blue-700 dark:text-blue-300" aria-hidden="true" />
            <span>Distribuição</span>
          </div>
          {existingRouting && initial ? (
            <DepartmentRoutingEditor
              departmentId={initial.id}
              readOnly={readOnly}
              onSaveReady={registerRoutingSave}
            />
          ) : (
            routingDraft && (
              <DepartmentRoutingFields
                form={routingDraft}
                setForm={updateRoutingDraft}
                readOnly={readOnly}
              />
            )
          )}
        </section>
      )}
      <fieldset disabled={readOnly} className="min-w-0 space-y-3 disabled:opacity-80">
        <div hidden={hasRouting && activeTab === "configuration"} className="space-y-3">
          {!clone && (
            <div className="flex items-center gap-2">
              <Switch
                id="department-active"
                checked={form.active !== false}
                onCheckedChange={(active) => setForm((current) => ({ ...current, active }))}
              />
              <label htmlFor="department-active" className="cursor-pointer text-sm">
                Ativo
              </label>
            </div>
          )}
          <div className="department-identity-grid">
            <div className="department-name-field">
              <Field
                label="Nome *"
                error={error && error !== "Informe o nome." ? error : undefined}
              >
                <Input
                  value={form.name ?? ""}
                  onChange={(e) => {
                    setForm({ ...form, name: e.target.value });
                    if (e.target.value.trim().length >= 2)
                      setError(duplicateNameError(e.target.value));
                  }}
                  aria-invalid={Boolean(error)}
                  className={requiredFieldClassName(Boolean(error))}
                />
              </Field>
            </div>
            <div className="contents">
              <Field label="Ícone">
                <DepartmentIconSelect
                  value={form.icon}
                  onChange={(icon) => setForm((current) => ({ ...current, icon }))}
                  disabled={readOnly}
                />
              </Field>
              <Field label="Cor">
                <div className="flex min-h-10 items-center gap-1 rounded-lg border border-border bg-surface-1 px-1.5">
                  <input
                    type="color"
                    value={completeHexColor(form.color)}
                    onChange={(e) => setForm({ ...form, color: normalizeHexColor(e.target.value) })}
                    className="h-6 w-9 shrink-0 cursor-pointer rounded border border-border bg-transparent"
                  />
                  <Input
                    value={form.color ?? "#3B82F6"}
                    onChange={(e) => setForm({ ...form, color: normalizeHexColor(e.target.value) })}
                    className="min-w-0 flex-1 border-0 bg-transparent uppercase focus:border-0 max-sm:!min-h-0 max-sm:!p-0"
                  />
                </div>
              </Field>
            </div>
          </div>
          <Field label="Nota">
            <Textarea
              rows={1}
              value={form.description ?? ""}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          </Field>
        </div>
        <div
          hidden={hasRouting && activeTab !== "configuration"}
          className="rounded-xl border border-border p-3"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 font-semibold text-text-primary">
              <Clock3 className="h-5 w-5 text-blue-700 dark:text-blue-300" />
              <span>Encerramento por inatividade</span>
            </div>
            <div className="flex items-center gap-2">
              <Switch
                id="department-inactivity-closure"
                checked={form.inactivityClosureEnabled === true}
                onCheckedChange={(inactivityClosureEnabled) => {
                  setInactivityErrors({ timeout: false, message: false });
                  setForm((current) => ({ ...current, inactivityClosureEnabled }));
                }}
              />
              <label htmlFor="department-inactivity-closure" className="text-sm text-text-muted">
                {form.inactivityClosureEnabled ? "Ativado" : "Desativado"}
              </label>
            </div>
          </div>
          {form.inactivityClosureEnabled && (
            <div className="mt-3 space-y-3">
              <div className="w-full">
                <Field label="Tempo sem resposta do cliente *">
                  <div
                    className={`flex overflow-hidden rounded-lg border border-border bg-surface-1 ${requiredFieldClassName(inactivityErrors.timeout)}`}
                  >
                    <Input
                      type="number"
                      min={1}
                      max={10080}
                      value={form.inactivityTimeoutMinutes ?? ""}
                      onChange={(event) => {
                        if (event.target.value)
                          setInactivityErrors((current) => ({ ...current, timeout: false }));
                        setForm((current) => ({
                          ...current,
                          inactivityTimeoutMinutes: event.target.value
                            ? Number(event.target.value)
                            : null,
                        }));
                      }}
                      className="rounded-none border-0"
                      aria-invalid={inactivityErrors.timeout}
                    />
                    <span className="flex items-center border-l border-border px-3 text-sm text-text-muted">
                      minutos
                    </span>
                  </div>
                </Field>
              </div>
              <Field label="Mensagem *">
                <GreetingMessageEditor
                  value={form.inactivityClosureMessage ?? ""}
                  attachment={null}
                  variables={mergeMessageVariables(CONNECTION_MESSAGE_VARIABLES, [])}
                  disabled={readOnly}
                  invalid={inactivityErrors.message}
                  placeholder="Digite a mensagem de encerramento..."
                  showAttachment={false}
                  showEmoji
                  maxLength={4000}
                  rows={4}
                  onChange={(value) => {
                    if (value.trim())
                      setInactivityErrors((current) => ({ ...current, message: false }));
                    setForm((current) => ({
                      ...current,
                      inactivityClosureMessage: value,
                    }));
                  }}
                />
              </Field>
            </div>
          )}
          <div
            role="note"
            data-department-inactivity-notice
            className="mt-3 flex items-center gap-2 rounded-lg bg-blue-50 px-3 py-2 text-xs text-blue-700 dark:bg-blue-950/30 dark:text-blue-300"
          >
            <Info className="h-4 w-4 shrink-0" />
            <span>
              Aplicável somente a conversas individuais. Grupos não são encerrados por inatividade.
              <br />O prazo começa após a mensagem do atendente. Se o cliente responder, a contagem
              é interrompida.
            </span>
          </div>
        </div>
      </fieldset>
    </Modal>
  );
}

function DepartmentDeactivationModal({
  value,
  connectionOptions,
  targets,
  busy,
  onTargetChange,
  onClose,
  onConfirm,
}: {
  value: { department: ApiDepartment; preview: DepartmentDeactivationPreview } | null;
  connectionOptions: Array<Pick<ApiMessagingConnection, "id" | "name">>;
  targets: Record<string, string>;
  busy: boolean;
  onTargetChange: (connectionId: string | null, departmentId: string) => void;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const groups = value?.preview.groups ?? [];
  const ready =
    groups.length > 0 &&
    groups.every(
      (group) =>
        !!targets[group.connectionId ?? ""] &&
        group.destinations.some(
          (destination) => destination.id === targets[group.connectionId ?? ""],
        ),
    );
  return (
    <Modal
      open={!!value}
      onClose={onClose}
      title="Inativar Departamento"
      size="md"
      dismissible={!busy}
      footer={
        <>
          <Button variant="ghost" size="sm" disabled={busy} onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" size="sm" disabled={!ready || busy} onClick={onConfirm}>
            Confirmar
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <ConfirmationWarning framed tone="warning">
          <div className="space-y-1 text-sm">
            <p className="font-semibold">
              Existem {value?.preview.openConversationCount ?? 0} conversas ativas vinculadas a este
              departamento.
            </p>
            <p className="text-muted-foreground">
              Selecione o destino compatível para cada instância. A inativação ocorrerá somente após
              todas as transferências.
            </p>
          </div>
        </ConfirmationWarning>
        {groups.map((group) => {
          const key = group.connectionId ?? "";
          const connectionName = group.connectionId
            ? (connectionOptions.find((connection) => connection.id === group.connectionId)?.name ??
              "Instância")
            : "Sem instância";
          return (
            <Field
              key={key || "without-connection"}
              label={`${connectionName} · ${group.count} conversa${group.count === 1 ? "" : "s"}`}
            >
              <Select
                value={targets[key] ?? ""}
                onChange={(event) => onTargetChange(group.connectionId, event.target.value)}
              >
                <option value="">Selecione um departamento ativo</option>
                {group.destinations.map((destination) => (
                  <option key={destination.id} value={destination.id}>
                    {destination.name}
                  </option>
                ))}
              </Select>
              {group.destinations.length === 0 && (
                <p className="mt-1 text-xs text-destructive">
                  Não existe departamento ativo e compatível para esta instância.
                </p>
              )}
            </Field>
          );
        })}
      </div>
    </Modal>
  );
}

function EntityFormLog({
  show,
  createdAt,
  updatedAt,
}: {
  show: boolean;
  createdAt?: string | null;
  updatedAt?: string | null;
}) {
  if (!show) return <span aria-hidden="true" />;
  return (
    <div className="min-w-0 text-left text-[11px] leading-4 text-muted-foreground sm:text-xs sm:leading-5">
      <div className="truncate">
        <span className="font-semibold text-foreground">Criado:</span> {formatDateTime(createdAt)}
      </div>
      <div className="truncate">
        <span className="font-semibold text-foreground">Editado:</span> {formatDateTime(updatedAt)}
      </div>
    </div>
  );
}

function formatDateTime(value?: string | null) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }).replace(",", "");
}

function normalizeHexColor(value?: string | null, _fallback = "#3B82F6") {
  const digits = String(value ?? "")
    .replace(/[^0-9a-fA-F]/g, "")
    .slice(0, 6);
  return `#${digits.toUpperCase()}`;
}

function completeHexColor(value?: string | null, fallback = "#3B82F6") {
  const normalized = normalizeHexColor(value);
  return normalized.length === 7 ? normalized : normalizeHexColor(fallback);
}
