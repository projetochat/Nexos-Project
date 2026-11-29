import { catalogCardDescription } from "@/lib/catalog-card-description";
import { ColorInput } from "@/components/trixus-library/color-input";
import { matchesSearch as searchTextMatches } from "@/lib/search-text";
import { RecordActionGroup } from "@/components/trixus-library/record-action-group";
import { ReadonlySection, ReadonlyRecordModal } from "@/components/trixus-library";
import { RecordStatusFilter } from "@/components/record-status-filter";
import { matchesRecordStatus, type RecordStatusFilterValue } from "@/lib/record-status-filter";
import { RecordCard } from "@/components/trixus-library";
import { RecordAction } from "@/components/trixus-library";
import { RefreshContent, useManualRefresh } from "@/components/trixus-library";
import { EmptyState } from "@/components/trixus-library";
import { FilterGrid } from "@/components/trixus-library";
import { recordCountLabel } from "@/lib/record-count-label";
import { registrationSaveLabel } from "@/lib/registration-button";
import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Eye, Pencil, Plus, Tag, Trash2, Volume2 } from "lucide-react";
import { toast } from "sonner";
import { AppShell, PageContainer } from "@/components/app-shell";
import {
  Button,
  Badge,
  Card,
  Field,
  Input,
  SectionHeader,
  SearchInput,
  Select,
  Textarea,
} from "@/components/trixus-library";
import { Modal } from "@/components/trixus-library";
import { DeletionConfirmDialog } from "@/components/trixus-library";
import { Switch } from "@/components/ui/switch";
import { useDisclosure } from "@/hooks/use-disclosure";
import { num } from "@/lib/format";
import { crmApi, type ApiTag } from "@/lib/trixus-api";
import { useChatPerms } from "@/lib/perms";
import { sortByOptionLabel } from "@/lib/sort-options";
import { usePresentedSession as useSession } from "@/lib/unified-session-runtime";
import { requiredFieldClassName, showRequiredFieldsToast } from "@/lib/required-fields";

const tagsQueryKey = ["trixus", "tags"] as const;

function tagWithLogFallback(tag: ApiTag, previous?: ApiTag | null) {
  const now = new Date().toISOString();
  return {
    ...tag,
    createdAt: tag.createdAt ?? previous?.createdAt ?? now,
    updatedAt: tag.updatedAt ?? now,
  };
}

export function TagSoundStatus({
  enabled,
  iconOnly = false,
}: {
  enabled: boolean;
  iconOnly?: boolean;
}) {
  if (!enabled) return null;
  if (iconOnly) {
    return (
      <span
        className="inline-flex items-center"
        role="img"
        aria-label="Aviso sonoro ativado"
        title="Aviso sonoro ativado"
      >
        <Volume2 className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
      </span>
    );
  }
  return (
    <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
      <Volume2 className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
      <span>Aviso sonoro ativado</span>
    </p>
  );
}

export function Page() {
  const manualRefresh = useManualRefresh();
  const qc = useQueryClient();
  const perms = useChatPerms();
  const canCreateCatalog = perms.pode_criar_etiquetas;
  const canUpdateCatalog = perms.pode_editar_etiquetas;
  const canReadCatalog = useSession((state) => state.user?.permissions?.includes("chat.tags.read"));
  const canDeleteCatalog = useSession((state) =>
    state.user?.permissions?.includes("chat.tags.delete"),
  );
  const nova = useDisclosure();
  const [editing, setEditing] = React.useState<ApiTag | null>(null);
  const [viewing, setViewing] = React.useState<ApiTag | null>(null);
  const [duplicating, setDuplicating] = React.useState<ApiTag | null>(null);
  const [deleting, setDeleting] = React.useState<ApiTag | null>(null);
  const [query, setQuery] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<RecordStatusFilterValue>("all");
  const [soundFilter, setSoundFilter] = React.useState("all");
  const {
    data: etiquetas = [],
    isLoading,
    isFetching,
    refetch: refetchTags,
  } = useQuery({
    queryKey: tagsQueryKey,
    queryFn: crmApi.listTagsCatalog,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
  });

  const filtered = React.useMemo(() => {
    const q = normalizeSearch(query);
    const matchingTags = q
      ? etiquetas.filter((tag) => searchTextMatches(normalizeSearch(tag.nome), q))
      : etiquetas;
    return sortByOptionLabel(
      matchingTags
        .filter((tag) => matchesRecordStatus(tag.active, statusFilter))
        .filter(
          (tag) =>
            soundFilter === "all" ||
            Boolean(tag.notifyOnNewConversation) === (soundFilter === "enabled"),
        ),
      (tag) => tag.nome,
    );
  }, [etiquetas, query, soundFilter, statusFilter]);
  const refresh = () => qc.invalidateQueries({ queryKey: tagsQueryKey });

  return (
    <AppShell>
      <PageContainer>
        <SectionHeader
          title="Etiquetas"
          subtitle={recordCountLabel(etiquetas.length)}
          actions={
            <div className="flex justify-end gap-2">
              {canCreateCatalog && (
                <Button variant="primary" size="sm" onClick={nova.show}>
                  <Plus className="h-3.5 w-3.5" /> Nova Etiqueta
                </Button>
              )}
            </div>
          }
        />

        <Card className="mb-3 p-4">
          <FilterGrid
            clearFilters={{
              active: Boolean(query.trim() || soundFilter !== "all" || statusFilter !== "all"),
              onClear: () => {
                setQuery("");
                setSoundFilter("all");
                setStatusFilter("all");
              },
            }}
            className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]"
          >
            <Field label="Busca">
              <SearchInput value={query} onChange={setQuery} placeholder="Buscar etiqueta..." />
            </Field>
            <Field label="Aviso sonoro">
              <Select value={soundFilter} onChange={(event) => setSoundFilter(event.target.value)}>
                <option value="all">Todos</option>
                <option value="enabled">Habilitado</option>
                <option value="disabled">Desabilitado</option>
              </Select>
            </Field>
            <RecordStatusFilter value={statusFilter} onChange={setStatusFilter} />
          </FilterGrid>
        </Card>

        <RefreshContent refreshing={manualRefresh.refreshing}>
          <div className="grid gap-3 md:grid-cols-3 2xl:grid-cols-4">
            {filtered.map((etiqueta) => (
              <RecordCard
                key={etiqueta.id}
                className="flex min-w-0 flex-col p-4 transition hover:border-primary/35 hover:bg-surface-1"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <span
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-white"
                    style={{ background: etiqueta.cor }}
                  >
                    <Tag className="h-4 w-4" />
                  </span>
                  <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto_auto] items-start">
                    <p
                      className="col-start-1 row-start-1 min-w-0 truncate pr-3 font-semibold"
                      title={etiqueta.nome}
                    >
                      {etiqueta.nome}
                    </p>
                    <div className="col-span-2 col-start-2 row-start-1 justify-self-end">
                      <Badge tone={etiqueta.active !== false ? "success" : "destructive"}>
                        {etiqueta.active !== false ? "Ativo" : "Inativo"}
                      </Badge>
                    </div>
                    <p
                      className="col-span-2 col-start-1 row-start-2 mt-0.5 min-w-0 truncate pr-2 text-xs text-muted-foreground"
                      title={etiqueta.descricao?.trim() || "Sem descrição"}
                    >
                      {catalogCardDescription(etiqueta.descricao || "Sem descrição")}
                    </p>
                    {etiqueta.notifyOnNewConversation === true && (
                      <div className="col-span-2 col-start-2 row-start-2 mt-0.5 flex h-4 items-center justify-center">
                        <TagSoundStatus enabled iconOnly />
                      </div>
                    )}
                  </div>
                </div>
                {(canReadCatalog || canCreateCatalog || canUpdateCatalog || canDeleteCatalog) && (
                  <div
                    data-record-actions
                    className="mt-3 flex min-h-11 items-end justify-end border-t border-border pt-3"
                  >
                    <RecordActionGroup>
                      <div className="flex shrink-0 gap-1.5">
                        {canReadCatalog && (
                          <RecordAction
                            label="Visualizar"
                            title="Visualizar"
                            ariaLabel={`Visualizar ${etiqueta.nome}`}
                            onClick={() => setViewing(etiqueta)}
                            icon={<Eye />}
                            success
                          />
                        )}
                        {canCreateCatalog && (
                          <RecordAction
                            label="Duplicar"
                            title="Duplicar"
                            ariaLabel={`Duplicar ${etiqueta.nome}`}
                            onClick={() => setDuplicating(etiqueta)}
                            icon={<Copy />}
                          />
                        )}
                        {canUpdateCatalog && (
                          <RecordAction
                            label="Editar"
                            title="Editar"
                            ariaLabel={`Editar ${etiqueta.nome}`}
                            onClick={() => setEditing(etiqueta)}
                            icon={<Pencil />}
                          />
                        )}
                        {canDeleteCatalog && (
                          <RecordAction
                            label="Excluir"
                            title="Excluir"
                            ariaLabel={`Excluir ${etiqueta.nome}`}
                            onClick={() => setDeleting(etiqueta)}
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
            {isLoading && (
              <div className="col-span-full rounded-lg border border-border p-8 text-center text-sm text-muted-foreground">
                Carregando...
              </div>
            )}
            {!isLoading && filtered.length === 0 && (
              <div className="col-span-full">
                <EmptyState
                  icon={<Tag className="h-5 w-5" />}
                  title="Nenhuma etiqueta cadastrada"
                  description="Ajuste os filtros ou cadastre uma nova etiqueta."
                />
              </div>
            )}
          </div>
        </RefreshContent>
        {canCreateCatalog && (
          <EtiquetaForm
            open={nova.open}
            tags={etiquetas}
            onClose={nova.hide}
            onSubmit={async (data) => {
              const created = await crmApi.createTag(data);
              qc.setQueryData<ApiTag[]>(tagsQueryKey, (current = []) => [
                tagWithLogFallback(created),
                ...current,
              ]);
              toast.success("Etiqueta criada");
              setQuery("");
              await refresh();
              nova.hide();
            }}
          />
        )}
        {canCreateCatalog && (
          <EtiquetaForm
            open={!!duplicating}
            tags={etiquetas}
            initial={duplicating ?? undefined}
            clone
            onClose={() => setDuplicating(null)}
            onSubmit={async (data) => {
              const created = await crmApi.createTag(data);
              qc.setQueryData<ApiTag[]>(tagsQueryKey, (current = []) => [
                tagWithLogFallback(created),
                ...current,
              ]);
              toast.success("Etiqueta criada");
              setQuery("");
              await refresh();
              setDuplicating(null);
            }}
          />
        )}
        {canUpdateCatalog && (
          <EtiquetaForm
            open={!!editing}
            tags={etiquetas}
            initial={editing ?? undefined}
            onClose={() => setEditing(null)}
            onSubmit={async (data) => {
              if (!editing) return;
              const updated = await crmApi.updateTag(editing.id, data);
              qc.setQueryData<ApiTag[]>(tagsQueryKey, (current = []) =>
                current.map((tag) =>
                  tag.id === updated.id ? tagWithLogFallback(updated, tag) : tag,
                ),
              );
              toast.success("Etiqueta atualizada");
              setQuery("");
              await refresh();
              setEditing(null);
            }}
          />
        )}
        {canReadCatalog && (
          <EtiquetaForm
            open={!!viewing}
            tags={etiquetas}
            initial={viewing ?? undefined}
            readOnly
            onClose={() => setViewing(null)}
          />
        )}
        <DeletionConfirmDialog
          open={!!deleting}
          resourceKey={`tag:${deleting?.id ?? "none"}`}
          onOpenChange={(open) => {
            if (!open) setDeleting(null);
          }}
          loadImpact={(signal) => {
            if (!deleting) return Promise.reject(new Error("Etiqueta não selecionada."));
            return crmApi.tagDeletionPreview(deleting.id, signal);
          }}
          onConfirm={({ snapshotToken, signal }) => {
            if (!deleting) return Promise.reject(new Error("Etiqueta não selecionada."));
            return crmApi.archiveTag(deleting.id, snapshotToken, signal);
          }}
          onDeleted={() => {
            void refresh();
            setDeleting(null);
          }}
          formatError={(error) => (error as Error).message}
        />
      </PageContainer>
    </AppShell>
  );
}

function normalizeSearch(value: string) {
  return value
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export function EtiquetaForm({
  open,
  onClose,
  onSubmit,
  initial,
  clone = false,
  readOnly = false,
  tags,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit?: (data: {
    name: string;
    description?: string;
    color?: string;
    active?: boolean;
    notifyOnNewConversation?: boolean;
  }) => Promise<void>;
  initial?: ApiTag;
  clone?: boolean;
  readOnly?: boolean;
  tags: ApiTag[];
}) {
  const [name, setName] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [color, setColor] = React.useState("#3B82F6");
  const [active, setActive] = React.useState(true);
  const [notifyOnNewConversation, setNotifyOnNewConversation] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [nameError, setNameError] = React.useState("");
  const duplicateNameError = (value: string) => {
    const normalizedName = normalizeSearch(value);
    if (!normalizedName) return "";
    return tags.some(
      (tag) =>
        tag.id !== (initial && !clone ? initial.id : undefined) &&
        normalizeSearch(tag.nome) === normalizedName,
    )
      ? "Já existe uma etiqueta com este nome."
      : "";
  };

  React.useEffect(() => {
    setName(initial ? (clone ? `${initial.nome} - Cópia` : initial.nome) : "");
    setDescription(initial?.descricao ?? "");
    setColor(initial?.cor ?? "#3B82F6");
    setActive(clone ? true : initial?.active !== false);
    setNotifyOnNewConversation(clone ? false : initial?.notifyOnNewConversation === true);
    setNameError("");
  }, [clone, initial, open]);

  const submit = async () => {
    if (readOnly || !onSubmit) return;
    if (name.trim().length < 2) {
      setNameError("Informe o nome.");
      showRequiredFieldsToast(["Nome"]);
      return;
    }
    const duplicateError = duplicateNameError(name);
    if (duplicateError) {
      setNameError(duplicateError);
      return;
    }
    setBusy(true);
    try {
      await onSubmit({
        name: name.trim(),
        description: description.trim(),
        color: completeHexColor(color),
        active,
        notifyOnNewConversation,
      });
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (readOnly)
    return (
      <ReadonlyRecordModal
        open={open}
        onClose={onClose}
        title="Visualizar Etiqueta"
        size="md"
        createdAt={initial?.createdAt}
        updatedAt={initial?.updatedAt}
      >
        <ReadonlySection
          title="Dados gerais"
          rows={[
            ["Situação", active ? "Ativo" : "Inativo"],
            ["Nome", name || "-"],
            [
              "Cor",
              <span className="inline-flex items-center gap-2">
                <span
                  className="h-4 w-4 rounded border border-border"
                  style={{ backgroundColor: color }}
                />
                {color}
              </span>,
            ],
            ["Nota", description || "-"],
            ["Aviso sonoro", notifyOnNewConversation ? "Sim" : "Não"],
          ]}
        />
      </ReadonlyRecordModal>
    );
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        readOnly
          ? "Visualizar Etiqueta"
          : initial && !clone
            ? "Editar Etiqueta"
            : clone
              ? "Duplicar Etiqueta"
              : "Nova Etiqueta"
      }
      size="md"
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
              <Button
                variant="primary"
                size="sm"
                className="save-action-button"
                onClick={submit}
                disabled={busy}
              >
                {busy ? "Salvando..." : registrationSaveLabel(Boolean(initial) && !clone)}
              </Button>
            )}
          </div>
        </div>
      }
    >
      <fieldset disabled={readOnly} className="min-w-0 disabled:opacity-80">
        <label className="mb-3 flex min-h-7 items-center gap-2 text-sm">
          <Switch checked={active} onCheckedChange={setActive} aria-label="Ativo" />
          <span>Ativo</span>
        </label>
        <div className="grid grid-cols-[minmax(7rem,1fr)_8.5rem] gap-3 sm:gap-3 sm:grid-cols-[minmax(0,1fr)_9rem]">
          <Field
            label="Nome *"
            error={nameError && nameError !== "Informe o nome." ? nameError : undefined}
          >
            <Input
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (event.target.value.trim().length >= 2)
                  setNameError(duplicateNameError(event.target.value));
              }}
              aria-invalid={!!nameError}
              className={requiredFieldClassName(Boolean(nameError))}
            />
          </Field>
          <Field label="Cor">
            <ColorInput
              label="Cor da etiqueta"
              value={color}
              onChange={(value) => setColor(normalizeHexColor(value))}
            />
          </Field>
        </div>
        <Field label="Descrição">
          <Textarea
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            maxLength={240}
            rows={3}
            placeholder="Como esta etiqueta será utilizada"
          />
        </Field>
        <label className="mt-3 flex min-h-7 items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900 dark:border-blue-800 dark:bg-blue-950/30 dark:text-blue-100">
          <Volume2 className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span className="flex-1">
            <span className="block font-medium">Aviso sonoro em nova conversa</span>
            <span className="block text-xs text-blue-700 dark:text-blue-300">
              Toca uma única vez quando esta etiqueta estiver em uma nova conversa passiva.
            </span>
          </span>
          <Switch
            checked={notifyOnNewConversation}
            onCheckedChange={setNotifyOnNewConversation}
            aria-label="Aviso sonoro em nova conversa"
          />
        </label>
      </fieldset>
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
