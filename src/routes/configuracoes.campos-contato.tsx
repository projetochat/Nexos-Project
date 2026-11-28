import { NumberInput } from "@/components/trixus-library/typed-inputs";
import { matchesSearch as searchTextMatches } from "@/lib/search-text";
import { RecordActionGroup } from "@/components/trixus-library/record-action-group";
import { useTenantEntitlements, tenantModules } from "@/hooks/use-tenant-entitlements";
import { isChatOnlyTenant } from "@/lib/registration-catalog";
import {
  DataTable,
  DataTableHead,
  DataTableRow,
  DataTableHeaderCell,
  DataTableBody,
  DataTableCell,
} from "@/components/trixus-library";
import { RefreshContent, useManualRefresh } from "@/components/trixus-library";
import { RecordActionsHeader } from "@/components/trixus-library";
import { FilterGrid } from "@/components/trixus-library";
import { registrationSaveLabel } from "@/lib/registration-button";
import { redirect as registrationRedirect } from "@tanstack/react-router";
import {
  CUSTOM_FIELD_FORMATS,
  customFieldFormat,
  type CustomFieldFormat,
} from "@/lib/custom-field-formats";
import * as React from "react";
import { listOptionsFromText } from "@/lib/contact-custom-field-options";
import { createFileRoute } from "@tanstack/react-router";
import { Copy, ListFilter, GripVertical, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Modal } from "@/components/trixus-library";
import { DeletionConfirmDialog } from "@/components/trixus-library";
import { ClearFiltersButton } from "@/components/trixus-library";
import { useDisclosure } from "@/hooks/use-disclosure";
import {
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
import { useIsMobile } from "@/hooks/use-mobile";
import { crmApi, TrixusApiError, type ApiContactCustomField } from "@/lib/trixus-api";
import {
  isNativeContactFieldName,
  NATIVE_MESSAGE_VARIABLE_KEYS,
  normalizeCustomFieldName,
  previewCustomFieldVariableKey,
  qualifiedCustomFieldVariableKey,
} from "@/lib/message-variables";
import { compareOptionLabels, sortByOptionLabel } from "@/lib/sort-options";
import { usePresentedSession as useSession } from "@/lib/unified-session-runtime";
import { Switch } from "@/components/ui/switch";
import { requiredFieldClassName, showRequiredFieldsToast } from "@/lib/required-fields";

// Stable empty snapshot while the authenticated session is loading.
const EMPTY_PERMISSIONS: string[] = [];

export const Route = createFileRoute("/configuracoes/campos-contato")({
  beforeLoad: ({ search }) => {
    throw registrationRedirect({
      to: "/configuracoes/campos-adicionais",
      search: search as never,
      replace: true,
    });
  },
  component: ContactFieldsSettings,
});

type TextVariant = "short" | "long" | "html";
type DateVariant = "date" | "datetime";
type ListVariant = "single" | "multi";
type NumberSymbol = "" | "R$" | "%" | "$" | "€" | "£" | "¥";

type FieldConfig = {
  text?: { variant?: TextVariant };
  number?: { decimals?: number; thousands?: boolean; symbol?: NumberSymbol };
  date?: { variant?: DateVariant };
  list?: { variant?: ListVariant };
};

type FieldForm = {
  table: "CONTACTS" | "CUSTOMERS";
  label: string;
  type: ApiContactCustomField["type"] | "custom";
  customFormat: CustomFieldFormat;
  required: boolean;
  tabName: string;
  groupName: string;
  textVariant: TextVariant;
  dateVariant: DateVariant;
  numberDecimals: number;
  numberThousands: boolean;
  numberSymbol: NumberSymbol;
  listVariant: ListVariant;
  note: string;
  optionsText: string;
};

const NUMBER_SYMBOL_OPTIONS: Array<{ value: NumberSymbol; label: string }> = [
  { value: "", label: "Nenhum" },
  { value: "%", label: "%: Percentual" },
  { value: "R$", label: "R$: Real " },
  { value: "$", label: "$: Dólar" },
  { value: "€", label: "€: Euro" },
  { value: "£", label: "£: Libra" },
  { value: "¥", label: "¥: Iene" },
];
const RESERVED_CONTACT_TAB = "Geral";
const RESERVED_CONTACT_GROUP = "Dados do contato";
const DEFAULT_CONTACT_CUSTOM_TAB = "Dados Adicionais";
const FIELD_NAME_CONFLICT_MESSAGE = "Já existe um campo com este nome. Informe um nome diferente.";

export function ContactFieldsSettings() {
  const manualRefresh = useManualRefresh();
  const permissions = useSession((state) => state.user?.permissions) ?? EMPTY_PERMISSIONS;
  const entitlements = useTenantEntitlements();
  const contactsTableOnly = isChatOnlyTenant(
    tenantModules(entitlements.data?.features, entitlements.isSuccess),
    permissions,
  );
  const tenantId = useSession((state) => state.user?.empresaId);
  const userId = useSession((state) => state.user?.id);
  const accessKey = `${tenantId ?? ""}:${userId ?? ""}`;
  const [creationAccess, setCreationAccess] = React.useState({
    key: "",
    allowed: false,
    pending: true,
  });
  const customerFieldsAllowed = creationAccess.key === accessKey && creationAccess.allowed;
  const creationAccessPending = creationAccess.key !== accessKey || creationAccess.pending;
  React.useEffect(() => {
    let cancelled = false;
    setCreationAccess({ key: accessKey, allowed: false, pending: true });
    Promise.resolve()
      .then(() => crmApi.customFieldCreationAccess())
      .then(
        (access) => {
          if (!cancelled)
            setCreationAccess({
              key: accessKey,
              allowed: access.customerFieldsAllowed === true,
              pending: false,
            });
        },
        () => {
          if (!cancelled) setCreationAccess({ key: accessKey, allowed: false, pending: false });
        },
      );
    return () => {
      cancelled = true;
    };
  }, [accessKey]);
  const canRead = permissions.includes("settings.manage");
  const canManage = permissions.includes("settings.manage");
  const [fields, setFields] = React.useState<ApiContactCustomField[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState(false);
  const [editing, setEditing] = React.useState<ApiContactCustomField | null>(null);
  const [duplicating, setDuplicating] = React.useState<ApiContactCustomField | null>(null);
  const [deleting, setDeleting] = React.useState<ApiContactCustomField | null>(null);
  const [query, setQuery] = React.useState("");
  const [typeFilter, setTypeFilter] = React.useState("");
  const [requiredFilter, setRequiredFilter] = React.useState("");
  const [tabFilter, setTabFilter] = React.useState("");
  const [groupFilter, setGroupFilter] = React.useState("");
  const hasFilters = Boolean(
    query.trim() || typeFilter || requiredFilter || tabFilter || groupFilter,
  );
  const clearFilters = () => {
    setQuery("");
    setTypeFilter("");
    setRequiredFilter("");
    setTabFilter("");
    setGroupFilter("");
  };
  const [draggingFieldId, setDraggingFieldId] = React.useState<string | null>(null);
  const [dragOverFieldId, setDragOverFieldId] = React.useState<string | null>(null);
  const create = useDisclosure();

  const load = React.useCallback(
    async (preserveContent = false) => {
      if (!canRead) {
        setLoading(false);
        return;
      }
      if (!preserveContent) setLoading(true);
      setLoadError(false);
      try {
        setFields(await crmApi.listContactCustomFields("ALL"));
      } catch (error) {
        setLoadError(true);
        if (preserveContent) throw error;
        toast.error("Falha ao carregar campos", { description: (error as Error).message });
      } finally {
        setLoading(false);
      }
    },
    [canRead],
  );

  React.useEffect(() => {
    void load();
  }, [load]);

  const save = async (data: FieldForm) => {
    if (!canManage) return;
    const payload = {
      table: data.table,
      label: data.label.trim(),
      type: data.type === "custom" ? ("text" as const) : data.type,
      required: data.type === "checkbox" ? false : data.required,
      tabName: data.tabName.trim(),
      groupName: data.groupName.trim(),
      mask: buildFieldMask(data),
      note: data.note.trim() || null,
      options:
        data.type === "list"
          ? listOptionsFromText(data.optionsText).map((item) => item.trim())
          : [],
    };
    const duplicate = fields.find(
      (field) =>
        field.id !== editing?.id &&
        (field.table ?? "CONTACTS") === payload.table &&
        normalizeFieldName(field.label) === normalizeFieldName(payload.label),
    );
    if (duplicate) {
      toast.error("Falha ao salvar campo", {
        description: FIELD_NAME_CONFLICT_MESSAGE,
      });
      return FIELD_NAME_CONFLICT_MESSAGE;
    }
    try {
      if (editing) {
        await crmApi.updateContactCustomField(editing.id, payload);
      } else {
        await crmApi.createContactCustomField(payload);
      }
      toast.success(editing ? "Campo atualizado" : "Campo criado");
      create.hide();
      setEditing(null);
      setDuplicating(null);
      await load();
    } catch (error) {
      const message =
        error instanceof TrixusApiError && error.code === "CONTACT_CUSTOM_FIELD_ALREADY_EXISTS"
          ? FIELD_NAME_CONFLICT_MESSAGE
          : (error as Error).message;
      toast.error("Falha ao salvar campo", { description: message });
      return error instanceof TrixusApiError && error.code === "CONTACT_CUSTOM_FIELD_ALREADY_EXISTS"
        ? FIELD_NAME_CONFLICT_MESSAGE
        : undefined;
    }
  };

  const orderedFields = React.useMemo(
    () => [...fields].sort((a, b) => a.position - b.position || a.label.localeCompare(b.label)),
    [fields],
  );

  const filteredFields = React.useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return orderedFields.filter((field) => {
      const tabName = displayFieldTab(field);
      const groupName = displayFieldGroup(field);
      const matchesQuery =
        !normalizedQuery ||
        searchTextMatches(field.label.toLowerCase(), normalizedQuery) ||
        searchTextMatches((field.note ?? "").toLowerCase(), normalizedQuery);
      const matchesType =
        !typeFilter || (customFieldFormat(field) ? "custom" : field.type) === typeFilter;
      const matchesRequired =
        !requiredFilter || (requiredFilter === "yes" ? field.required : !field.required);
      const matchesTab = !tabFilter || tabName === tabFilter;
      const matchesGroup = !groupFilter || groupName === groupFilter;
      return matchesQuery && matchesType && matchesRequired && matchesTab && matchesGroup;
    });
  }, [groupFilter, orderedFields, query, requiredFilter, tabFilter, typeFilter]);

  const tabOptions = React.useMemo(
    () =>
      sortByOptionLabel(uniqueLabels(fields.map(displayFieldTab).filter(Boolean)), (tab) => tab),
    [fields],
  );
  const groupOptions = React.useMemo(() => {
    const labels = uniqueLabels(fields.map(displayFieldGroup).filter(Boolean))
      .filter((group) => group !== "-")
      .sort(compareOptionLabels);
    return ["-", ...labels];
  }, [fields]);

  const reorderField = async (draggedId: string, targetId: string) => {
    if (!canManage) return;
    if (draggedId === targetId) return;
    const sourceIndex = orderedFields.findIndex((field) => field.id === draggedId);
    if (sourceIndex < 0 || !orderedFields.some((field) => field.id === targetId)) return;
    const previous = fields;
    const reordered = [...orderedFields];
    const [dragged] = reordered.splice(sourceIndex, 1);
    const nextTargetIndex = reordered.findIndex((field) => field.id === targetId);
    reordered.splice(nextTargetIndex, 0, dragged);
    setFields(reordered.map((field, position) => ({ ...field, position })));
    try {
      const updated = await crmApi.reorderContactCustomFields(reordered.map((item) => item.id));
      setFields(updated);
      toast.success("Ordem atualizada");
    } catch (error) {
      setFields(previous);
      toast.error("Falha ao ordenar campos", { description: (error as Error).message });
    }
  };

  if (!canRead) {
    return <Card className="p-5 text-sm text-muted-foreground">Permissão insuficiente.</Card>;
  }

  return (
    <Card className="p-4 sm:p-5">
      <SectionHeader
        title="Campos Adicionais"
        subtitle="Defina campos que aparecem no cadastro e edição de contatos e clientes."
        subtitleClassName="hidden md:block"
        actions={
          <div className="flex items-center justify-end gap-2">
            {canManage && (
              <Button
                variant="primary"
                size="sm"
                disabled={creationAccessPending}
                onClick={create.show}
              >
                <Plus className="h-3.5 w-3.5" /> Novo Campo
              </Button>
            )}
          </div>
        }
      />
      <div className="mb-3 rounded-lg border border-border bg-card p-4">
        <FilterGrid
          otherFieldPercent={15}
          className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-[minmax(10rem,1.25fr)_repeat(5,minmax(7rem,0.8fr))_auto]"
        >
          <div className="col-span-2 lg:col-span-1">
            <Field label="Busca">
              <SearchInput
                value={query}
                onChange={setQuery}
                placeholder="Buscar por nome ou nota explicativa..."
              />
            </Field>
          </div>
          <Field label="Tipo do Campo">
            <Select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)}>
              <option value="">Todos</option>
              <option value="text">Texto</option>
              <option value="number">Número</option>
              <option value="checkbox">Checkbox</option>
              <option value="list">Lista</option>
              <option value="date">Data</option>
              <option value="custom">Personalizado</option>
            </Select>
          </Field>
          <Field label="Obrigatório">
            <Select
              value={requiredFilter}
              onChange={(event) => setRequiredFilter(event.target.value)}
            >
              <option value="">Todos</option>
              <option value="yes">Sim</option>
              <option value="no">Não</option>
            </Select>
          </Field>
          <Field label="Aba">
            <Select value={tabFilter} onChange={(event) => setTabFilter(event.target.value)}>
              <option value="">Todas</option>
              {tabOptions.map((tab) => (
                <option key={tab} value={tab}>
                  {tab}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Agrupamento">
            <Select value={groupFilter} onChange={(event) => setGroupFilter(event.target.value)}>
              <option value="">Todos</option>
              {groupOptions.map((group) => (
                <option key={group} value={group}>
                  {group === "-" ? "- Sem agrupamento -" : group}
                </option>
              ))}
            </Select>
          </Field>
          {hasFilters && (
            <div className="flex items-end">
              <ClearFiltersButton onClick={clearFilters} />
            </div>
          )}
        </FilterGrid>
      </div>
      <RefreshContent refreshing={manualRefresh.refreshing}>
        {!loading && loadError && (
          <div role="alert" className="mt-3">
            <p>Não foi possível carregar os campos adicionais.</p>
            <Button variant="secondary" onClick={() => void load()}>
              Tentar novamente
            </Button>
          </div>
        )}
        {!loading && !loadError && filteredFields.length === 0 && (
          <EmptyState
            icon={<ListFilter className="h-5 w-5" />}
            title="Nenhum campo adicional encontrado"
            description="Ajuste os filtros ou cadastre um novo campo adicional."
          />
        )}
        {(loading || filteredFields.length > 0) && (
          <>
            <div
              className="mt-3 grid min-w-0 gap-3 md:hidden"
              aria-label="Campos adicionais em cards"
            >
              {loading && (
                <p role="status" className="py-8 text-center text-sm">
                  Carregando...
                </p>
              )}
              {!loading &&
                filteredFields.map((field) => (
                  <article
                    key={field.id}
                    className="min-w-0 rounded-xl border border-border bg-surface-1 p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="min-w-0 break-words text-sm font-semibold">{field.label}</h3>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        #{field.position + 1}
                      </span>
                    </div>
                    <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
                      {[
                        ["Tabela", field.table === "CUSTOMERS" ? "Clientes" : "Contatos"],
                        ["Tipo", fieldTypeLabel(field)],
                        ["Obrigatório", field.required ? "Sim" : "Não"],
                        ["Aba", displayFieldTab(field)],
                        ["Agrupamento", displayFieldGroup(field)],
                      ].map(([label, value]) => (
                        <div key={label} className="min-w-0">
                          <dt className="text-muted-foreground">{label}</dt>
                          <dd className="break-words">{value}</dd>
                        </div>
                      ))}
                    </dl>
                    {canManage && (
                      <div className="mt-3 flex justify-end gap-1 border-t border-border pt-2">
                        <RecordActionGroup>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="duplicate-action-button"
                            title="Duplicar"
                            disabled={creationAccessPending}
                            onClick={() => setDuplicating(field)}
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            title="Editar"
                            onClick={() => setEditing(field)}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="trash-action"
                            title="Excluir"
                            onClick={() => setDeleting(field)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </RecordActionGroup>
                      </div>
                    )}
                  </article>
                ))}
            </div>
            <div className="mt-3 hidden overflow-x-auto rounded-lg border border-border md:block">
              <DataTable className="w-full min-w-[58rem] table-fixed text-sm">
                <DataTableHead className="bg-surface-2 text-left text-xs uppercase tracking-widest text-muted-foreground">
                  <DataTableRow>
                    <DataTableHeaderCell className="w-24 px-4 py-3">Posição</DataTableHeaderCell>
                    <DataTableHeaderCell className="w-[24%] px-4 py-3">Campo</DataTableHeaderCell>
                    <DataTableHeaderCell className="w-28 px-4 py-3">Tabela</DataTableHeaderCell>
                    <DataTableHeaderCell className="w-32 px-4 py-3">Tipo</DataTableHeaderCell>
                    <DataTableHeaderCell className="w-36 px-4 py-3">
                      Obrigatório
                    </DataTableHeaderCell>
                    <DataTableHeaderCell className="w-36 px-4 py-3">Aba</DataTableHeaderCell>
                    <DataTableHeaderCell className="w-36 px-4 py-3">
                      Agrupamento
                    </DataTableHeaderCell>
                    <RecordActionsHeader className="w-40 px-4 py-3 text-center">
                      Ações
                    </RecordActionsHeader>
                  </DataTableRow>
                </DataTableHead>
                <DataTableBody className="divide-y divide-border">
                  {loading && (
                    <DataTableRow>
                      <DataTableCell
                        colSpan={8}
                        className="px-4 py-8 text-center text-muted-foreground"
                      >
                        Carregando...
                      </DataTableCell>
                    </DataTableRow>
                  )}
                  {!loading &&
                    filteredFields.map((field) => (
                      <DataTableRow
                        key={field.id}
                        draggable={canManage}
                        onDragStart={(event) => {
                          event.dataTransfer.effectAllowed = "move";
                          event.dataTransfer.setData("text/plain", field.id);
                          setDraggingFieldId(field.id);
                        }}
                        onDragOver={(event) => {
                          event.preventDefault();
                          event.dataTransfer.dropEffect = "move";
                          setDragOverFieldId(field.id);
                        }}
                        onDragLeave={() =>
                          setDragOverFieldId((current) => (current === field.id ? null : current))
                        }
                        onDrop={(event) => {
                          event.preventDefault();
                          const draggedId =
                            event.dataTransfer.getData("text/plain") || draggingFieldId;
                          setDragOverFieldId(null);
                          setDraggingFieldId(null);
                          if (draggedId) void reorderField(draggedId, field.id);
                        }}
                        onDragEnd={() => {
                          setDraggingFieldId(null);
                          setDragOverFieldId(null);
                        }}
                        className={`transition hover:bg-surface-1 ${
                          draggingFieldId === field.id ? "opacity-50" : ""
                        } ${dragOverFieldId === field.id ? "bg-primary/5" : ""}`}
                      >
                        <DataTableCell className="px-4 py-3 text-muted-foreground">
                          <div className="flex cursor-grab items-center gap-2 active:cursor-grabbing">
                            <GripVertical className="h-4 w-4 text-muted-foreground" />
                            <span className="w-8 font-mono">{field.position + 1}</span>
                          </div>
                        </DataTableCell>
                        <DataTableCell className="px-4 py-3 font-medium">
                          {field.label}
                        </DataTableCell>
                        <DataTableCell className="px-4 py-3 text-muted-foreground">
                          {field.table === "CUSTOMERS" ? "Clientes" : "Contatos"}
                        </DataTableCell>
                        <DataTableCell className="px-4 py-3 text-muted-foreground">
                          {fieldTypeLabel(field)}
                        </DataTableCell>
                        <DataTableCell className="px-4 py-3 text-muted-foreground">
                          {field.required ? "Sim" : "Não"}
                        </DataTableCell>
                        <DataTableCell className="px-4 py-3 text-muted-foreground">
                          {displayFieldTab(field)}
                        </DataTableCell>
                        <DataTableCell className="px-4 py-3 text-muted-foreground">
                          {displayFieldGroup(field)}
                        </DataTableCell>
                        <DataTableCell className="px-4 py-3">
                          {canManage && (
                            <div className="flex justify-center gap-1">
                              <RecordActionGroup>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="duplicate-action-button"
                                  title="Duplicar"
                                  disabled={creationAccessPending}
                                  onClick={() => setDuplicating(field)}
                                >
                                  <Copy className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  title="Editar"
                                  onClick={() => setEditing(field)}
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  title="Excluir"
                                  className="trash-action"
                                  onClick={() => setDeleting(field)}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </RecordActionGroup>
                            </div>
                          )}
                        </DataTableCell>
                      </DataTableRow>
                    ))}
                  {!loading && filteredFields.length === 0 && (
                    <DataTableRow>
                      <DataTableCell
                        colSpan={8}
                        className="px-4 py-8 text-center text-muted-foreground"
                      >
                        Nenhum campo adicional cadastrado.
                      </DataTableCell>
                    </DataTableRow>
                  )}
                </DataTableBody>
              </DataTable>
            </div>
          </>
        )}
      </RefreshContent>
      {canManage && (
        <>
          <ContactFieldFormModal
            open={create.open || !!editing || !!duplicating}
            fields={fields}
            customerFieldsAllowed={customerFieldsAllowed}
            contactsTableOnly={contactsTableOnly}
            initial={editing ?? duplicating ?? undefined}
            clone={!!duplicating}
            onClose={() => {
              create.hide();
              setEditing(null);
              setDuplicating(null);
            }}
            onSubmit={save}
          />
          <DeletionConfirmDialog
            open={!!deleting}
            initialFocus="confirm"
            resourceKey={`contact-custom-field:${deleting?.id ?? "none"}`}
            onOpenChange={(open) => {
              if (!open) setDeleting(null);
            }}
            loadImpact={(signal) => {
              if (!deleting) return Promise.reject(new Error("Campo não selecionado."));
              return crmApi.contactCustomFieldDeletionPreview(deleting.id, signal);
            }}
            onConfirm={({ snapshotToken, signal }) => {
              if (!deleting) return Promise.reject(new Error("Campo não selecionado."));
              return crmApi.deleteContactCustomField(deleting.id, snapshotToken, signal);
            }}
            onDeleted={() => {
              setDeleting(null);
              void load();
            }}
            formatError={(error) => (error as Error).message}
          />
        </>
      )}
    </Card>
  );
}

function ContactFieldFormModal({
  open,
  onClose,
  onSubmit,
  initial,
  clone = false,
  fields,
  customerFieldsAllowed = false,
  contactsTableOnly = false,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (data: FieldForm) => void | string | Promise<void | string>;
  initial?: ApiContactCustomField;
  clone?: boolean;
  fields: ApiContactCustomField[];
  customerFieldsAllowed?: boolean;
  contactsTableOnly?: boolean;
}) {
  const isMobile = useIsMobile();
  const [form, setForm] = React.useState<FieldForm>(emptyFieldForm());
  const [labelError, setLabelError] = React.useState("");
  const [requiredErrors, setRequiredErrors] = React.useState({ label: false, tabName: false });
  const [saving, setSaving] = React.useState(false);
  const [draggingOptionIndex, setDraggingOptionIndex] = React.useState<number | null>(null);
  const duplicateLabelError = (label: string) => {
    const normalizedLabel = normalizeFieldName(label);
    if (!normalizedLabel) return "";
    const technicalKey = previewCustomFieldVariableKey(label);
    if (
      isNativeContactFieldName(label) ||
      (NATIVE_MESSAGE_VARIABLE_KEYS as readonly string[]).includes(technicalKey)
    ) {
      return FIELD_NAME_CONFLICT_MESSAGE;
    }
    return fields.some(
      (field) =>
        field.id !== (initial && !clone ? initial.id : undefined) &&
        (field.table ?? "CONTACTS") === form.table &&
        (normalizeFieldName(field.label) === normalizedLabel ||
          ((!initial || clone) && field.variableKey === technicalKey)),
    )
      ? FIELD_NAME_CONFLICT_MESSAGE
      : "";
  };
  React.useEffect(() => {
    if (!open) return;
    const next = initial ? fieldToForm(initial, clone) : emptyFieldForm();
    setForm(
      ((!initial || clone) && contactsTableOnly) ||
        (clone && !customerFieldsAllowed && next.table === "CUSTOMERS")
        ? { ...next, table: "CONTACTS" }
        : next,
    );
    setLabelError("");
    setRequiredErrors({ label: false, tabName: false });
    setSaving(false);
    setDraggingOptionIndex(null);
  }, [clone, initial, open, customerFieldsAllowed, contactsTableOnly]);

  const save = async () => {
    if (saving) return;
    const nextRequiredErrors = {
      label: form.label.trim().length < 2,
      tabName: form.tabName.trim().length < 2,
    };
    if (nextRequiredErrors.label || nextRequiredErrors.tabName) {
      setRequiredErrors(nextRequiredErrors);
      showRequiredFieldsToast([
        ...(nextRequiredErrors.label ? ["Nome"] : []),
        ...(nextRequiredErrors.tabName ? ["Aba"] : []),
      ]);
      return;
    }
    const duplicateError = duplicateLabelError(form.label);
    if (duplicateError) {
      setLabelError(duplicateError);
      return;
    }
    if (isReservedContactTab(form.tabName)) {
      toast.error("A aba Geral é reservada para os campos padrão do contato.");
      return;
    }
    if (form.groupName.trim() && isReservedContactGroup(form.groupName)) {
      toast.error("Este agrupamento é reservado para os campos padrão do contato.");
      return;
    }
    if (form.type === "list") {
      const options = listOptionsFromText(form.optionsText);
      if (options.some((option) => !option.trim())) {
        toast.error("Preencha ou remova as opções vazias da lista.");
        return;
      }
      const normalized = options.map((option) => option.trim().toLocaleLowerCase("pt-BR"));
      if (new Set(normalized).size !== normalized.length) {
        toast.error("Não é permitido repetir opções da lista.");
        return;
      }
    }
    setSaving(true);
    try {
      const serverError = await onSubmit(
        contactsTableOnly && (!initial || clone) ? { ...form, table: "CONTACTS" } : form,
      );
      if (serverError) setLabelError(serverError);
    } finally {
      setSaving(false);
    }
  };

  const technicalKey = qualifiedCustomFieldVariableKey(
    form.table,
    initial && !clone ? initial.variableKey : previewCustomFieldVariableKey(form.label),
  );
  const listOptions = listOptionsFromText(form.optionsText);
  const setListOptions = (options: string[]) =>
    setForm((current) => ({ ...current, optionsText: options.join("\n") }));

  return (
    <Modal
      open={open}
      onClose={onClose}
      dismissible={!saving}
      closeOnBackdrop={!saving}
      title={initial && !clone ? "Editar Campo" : clone ? "Duplicar Campo" : "Novo Campo"}
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button
            variant="primary"
            size="sm"
            className="save-action-button"
            onClick={() => void save()}
            disabled={saving}
          >
            {registrationSaveLabel(Boolean(initial) && !clone)}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {(!contactsTableOnly || (initial?.table === "CUSTOMERS" && !clone)) && (
          <Field label="Tabela *">
            <Select
              value={form.table}
              disabled={!!initial && !clone}
              onChange={(event) => {
                setForm({ ...form, table: event.target.value as FieldForm["table"] });
                setLabelError("");
              }}
            >
              <option value="CONTACTS">Contatos</option>
              {(customerFieldsAllowed || (initial?.table === "CUSTOMERS" && !clone)) && (
                <option value="CUSTOMERS">Clientes</option>
              )}
            </Select>
          </Field>
        )}
        <Field label="Nome *" error={labelError || undefined}>
          <Input
            value={form.label}
            onChange={(event) => {
              setForm({ ...form, label: event.target.value });
              setLabelError(duplicateLabelError(event.target.value));
              if (event.target.value.trim().length >= 2)
                setRequiredErrors((current) => ({ ...current, label: false }));
            }}
            aria-invalid={requiredErrors.label || !!labelError}
            className={requiredFieldClassName(requiredErrors.label || !!labelError)}
          />
        </Field>
        <Field label="Variável técnica">
          <Input value={technicalKey ? `{{${technicalKey}}}` : ""} readOnly />
        </Field>
        <div className="grid grid-cols-[minmax(0,1fr)_5.5rem] gap-3">
          <Field label="Tipo *">
            <Select
              value={form.type}
              disabled={!!initial && !clone}
              onChange={(event) => {
                const type = event.target.value as FieldForm["type"];
                setForm({ ...form, type, required: type === "checkbox" ? false : form.required });
              }}
            >
              <option value="text">Texto</option>
              <option value="number">Número</option>
              <option value="checkbox">Checkbox</option>
              <option value="list">Lista</option>
              <option value="date">Data</option>
              <option value="custom">Personalizado</option>
            </Select>
          </Field>
          {form.type !== "checkbox" && (
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
                Obrigatório
              </span>
              <span className="flex h-10 items-center justify-start">
                <Switch
                  checked={form.required}
                  onCheckedChange={(required) => setForm({ ...form, required })}
                  aria-label="Obrigatório"
                />
              </span>
            </label>
          )}
        </div>
        {form.type === "custom" && (
          <Field label="Formato do Campo *">
            <Select
              value={form.customFormat}
              onChange={(event) =>
                setForm({ ...form, customFormat: event.target.value as CustomFieldFormat })
              }
            >
              {CUSTOM_FIELD_FORMATS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {form.type === "text" && (
          <Field label="Formato do texto *">
            <Select
              value={form.textVariant}
              onChange={(event) =>
                setForm({ ...form, textVariant: event.target.value as TextVariant })
              }
            >
              <option value="short">Texto Curto</option>
              <option value="long">Texto Longo</option>
              <option value="html">Texto HTML</option>
            </Select>
          </Field>
        )}
        {form.type === "date" && (
          <Field label="Formato da data *">
            <Select
              value={form.dateVariant}
              onChange={(event) =>
                setForm({ ...form, dateVariant: event.target.value as DateVariant })
              }
              className="w-full whitespace-nowrap text-sm sm:min-w-56"
            >
              <option value="date">Data: 01/01/2026</option>
              <option value="datetime">
                {isMobile ? "Dt/Hr: 01/01/2026 10:06" : "Data/Hora: 01/01/2026 10:06"}
              </option>
            </Select>
          </Field>
        )}
        {form.type === "number" && (
          <div className="grid grid-cols-3 gap-2 md:gap-3">
            <Field label="Casas Decimais">
              <NumberInput
                min={0}
                max={6}
                value={String(form.numberDecimals)}
                onChange={(event) =>
                  setForm({ ...form, numberDecimals: clampInteger(event.target.value, 0, 6) })
                }
              />
            </Field>
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
                Separador Milhar
              </span>
              <span className="flex h-10 items-center justify-center rounded-lg border border-border bg-surface-1">
                <input
                  type="checkbox"
                  checked={form.numberThousands}
                  onChange={(event) => setForm({ ...form, numberThousands: event.target.checked })}
                />
              </span>
            </label>
            <Field label="Símbolo">
              <Select
                value={form.numberSymbol}
                onChange={(event) =>
                  setForm({ ...form, numberSymbol: event.target.value as NumberSymbol })
                }
              >
                {NUMBER_SYMBOL_OPTIONS.map((option) => (
                  <option key={option.value || "empty"} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        )}
        {form.type === "list" && (
          <div className="space-y-3">
            <Field label="Formato da lista *">
              <Select
                value={form.listVariant}
                onChange={(event) =>
                  setForm({ ...form, listVariant: event.target.value as ListVariant })
                }
              >
                <option value="single">Lista Simples</option>
                <option value="multi">Lista Múltipla</option>
              </Select>
            </Field>
            <div className="space-y-2">
              <div className="grid grid-cols-[2rem_minmax(0,1fr)_2.5rem] items-center gap-2">
                <span className="col-span-2 text-xs font-medium text-muted-foreground">
                  Opções da lista *
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  size="icon"
                  className="action-hover-primary justify-self-center"
                  aria-label="Adicionar opção da lista"
                  title="Adicionar opção"
                  onClick={() => setListOptions([...listOptions, ""])}
                >
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
              <div className="space-y-2">
                {listOptions.map((option, index) => (
                  <div
                    key={index}
                    className="grid grid-cols-[2rem_minmax(0,1fr)_2.5rem] items-center gap-2"
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={(event) => {
                      event.preventDefault();
                      if (draggingOptionIndex === null || draggingOptionIndex === index) return;
                      const reordered = [...listOptions];
                      const [moved] = reordered.splice(draggingOptionIndex, 1);
                      reordered.splice(index, 0, moved);
                      setListOptions(reordered);
                      setDraggingOptionIndex(null);
                    }}
                  >
                    <button
                      type="button"
                      draggable
                      className="flex h-10 cursor-grab items-center justify-center rounded-lg text-muted-foreground hover:bg-surface-2 active:cursor-grabbing"
                      aria-label={`Reordenar opção ${index + 1}`}
                      title="Arraste para reordenar"
                      onDragStart={() => setDraggingOptionIndex(index)}
                      onDragEnd={() => setDraggingOptionIndex(null)}
                    >
                      <GripVertical className="h-5 w-5" />
                    </button>
                    <Input
                      value={option}
                      aria-label={`Opção ${index + 1}`}
                      onChange={(event) => {
                        const next = [...listOptions];
                        next[index] = event.target.value;
                        setListOptions(next);
                      }}
                    />
                    <Button
                      type="button"
                      variant="secondary"
                      size="icon"
                      className="trash-action justify-self-center"
                      aria-label={`Excluir opção ${index + 1}`}
                      title="Excluir opção"
                      onClick={() => {
                        const next = listOptions.filter((_, optionIndex) => optionIndex !== index);
                        setListOptions(next.length ? next : [""]);
                      }}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
        <div className="grid gap-3 md:grid-cols-2">
          <div>
            <Field label="Aba *">
              <Input
                value={form.tabName}
                onChange={(event) => {
                  setForm({ ...form, tabName: event.target.value });
                  if (event.target.value.trim().length >= 2)
                    setRequiredErrors((current) => ({ ...current, tabName: false }));
                }}
                placeholder="Dados Adicionais"
                aria-invalid={requiredErrors.tabName}
                className={requiredFieldClassName(requiredErrors.tabName)}
              />
            </Field>
            {isReservedContactTab(form.tabName) && (
              <span className="mt-1 block text-[11px] text-destructive">
                Campos Adicionais não podem ser vinculados na aba Geral
              </span>
            )}
          </div>
          <Field label="Agrupamento">
            <Input
              value={form.groupName}
              onChange={(event) => setForm({ ...form, groupName: event.target.value })}
            />
          </Field>
        </div>
        <Field label="Nota explicativa">
          <Textarea
            rows={3}
            value={form.note}
            onChange={(event) => setForm({ ...form, note: event.target.value })}
            placeholder="A descrição informada aqui, ficará disponível como nota explicativa para esse campo dentro do cadastro de contatos."
            className="placeholder:text-xs placeholder:italic"
          />
        </Field>
      </div>
    </Modal>
  );
}

function emptyFieldForm(): FieldForm {
  return {
    table: "CONTACTS",
    label: "",
    type: "text",
    customFormat: "cpf_cnpj",
    required: false,
    tabName: DEFAULT_CONTACT_CUSTOM_TAB,
    groupName: "",
    textVariant: "short",
    dateVariant: "date",
    numberDecimals: 2,
    numberThousands: true,
    numberSymbol: "",
    listVariant: "single",
    note: "",
    optionsText: "",
  };
}

function fieldToForm(field: ApiContactCustomField, clone = false): FieldForm {
  const config = parseFieldConfig(field.mask);
  const tabName = field.tabName || "";
  const groupName = field.groupName || "";
  return {
    table: field.table ?? "CONTACTS",
    label: clone ? `${field.label} - Cópia` : field.label,
    type: customFieldFormat(field) ? "custom" : field.type,
    customFormat: customFieldFormat(field) ?? "cpf_cnpj",
    required: field.required,
    tabName: isReservedContactTab(tabName) ? "" : tabName,
    groupName: isReservedContactGroup(groupName) ? "" : groupName,
    textVariant: config.text?.variant ?? "short",
    dateVariant: config.date?.variant ?? "date",
    numberDecimals: config.number?.decimals ?? 2,
    numberThousands: config.number?.thousands ?? true,
    numberSymbol: config.number?.symbol ?? "",
    listVariant: config.list?.variant ?? "single",
    note: field.note ?? "",
    optionsText: field.options.join("\n"),
  };
}

function buildFieldMask(data: FieldForm) {
  if (data.type === "custom") return JSON.stringify({ custom: { format: data.customFormat } });
  if (data.type === "text") {
    return JSON.stringify({ text: { variant: data.textVariant } });
  }
  if (data.type === "number") {
    return JSON.stringify({
      number: {
        decimals: clampInteger(data.numberDecimals, 0, 6),
        thousands: data.numberThousands,
        symbol: data.numberSymbol,
      },
    });
  }
  if (data.type === "date") {
    return JSON.stringify({ date: { variant: data.dateVariant } });
  }
  if (data.type === "list") {
    return JSON.stringify({ list: { variant: data.listVariant } });
  }
  if (data.type === "checkbox") {
    return null;
  }
  return null;
}

function parseFieldConfig(mask?: string | null): FieldConfig {
  if (!mask?.trim().startsWith("{")) return {};
  try {
    return JSON.parse(mask) as FieldConfig;
  } catch {
    return {};
  }
}

function isReservedContactTab(value: string) {
  return value.trim().toLowerCase() === RESERVED_CONTACT_TAB.toLowerCase();
}

function isReservedContactGroup(value: string) {
  return value.trim().toLowerCase() === RESERVED_CONTACT_GROUP.toLowerCase();
}

function displayFieldTab(field: ApiContactCustomField) {
  return isReservedContactTab(field.tabName) ? DEFAULT_CONTACT_CUSTOM_TAB : field.tabName;
}

function displayFieldGroup(field: ApiContactCustomField) {
  return isReservedContactGroup(field.groupName) ? "-" : field.groupName || "-";
}

function uniqueLabels(values: string[]) {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}

function normalizeFieldName(value: string) {
  return normalizeCustomFieldName(value);
}

function clampInteger(value: string | number, min: number, max: number) {
  const parsed = typeof value === "number" ? value : Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return min;
  return Math.min(max, Math.max(min, parsed));
}

function fieldTypeLabel(field: ApiContactCustomField) {
  if (customFieldFormat(field)) return "Personalizado";
  if (field.type === "text") {
    const variant = parseFieldConfig(field.mask).text?.variant ?? "short";
    return { short: "Texto Curto", long: "Texto Longo", html: "Texto HTML" }[variant];
  }
  if (field.type === "date") {
    const variant = parseFieldConfig(field.mask).date?.variant ?? "date";
    return variant === "datetime" ? "Data/Hora" : "Data";
  }
  if (field.type === "list") {
    const variant = parseFieldConfig(field.mask).list?.variant ?? "single";
    return variant === "multi" ? "Lista Múltipla" : "Lista Simples";
  }
  return { number: "Número", checkbox: "Checkbox" }[field.type];
}
