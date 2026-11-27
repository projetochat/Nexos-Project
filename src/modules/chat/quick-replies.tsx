import { matchesSearch as searchTextMatches } from "@/lib/search-text";
import { RecordActionGroup } from "@/components/trixus-library/record-action-group";
import {
  ReadonlySection,
  ReadonlyRecordModal,
  ReadonlyAttachment,
} from "@/components/trixus-library";
import { RecordStatusFilter } from "@/components/record-status-filter";
import { matchesRecordStatus, type RecordStatusFilterValue } from "@/lib/record-status-filter";
import { RecordCard } from "@/components/trixus-library";
import { RecordAction } from "@/components/trixus-library";
import { RefreshContent, useManualRefresh } from "@/components/trixus-library";
import { MessageSquareText as EmptyReplyIcon } from "lucide-react";
import { FilterGrid } from "@/components/trixus-library";
import { registrationSaveLabel } from "@/lib/registration-button";
import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Eye, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { AppShell, PageContainer } from "@/components/app-shell";
import { InfoTooltip } from "@/components/info-tooltip";
import { MessageAttachmentMenu } from "@/components/message-attachment-menu";
import { MessageEmojiPicker } from "@/components/message-emoji-picker";
import { MessageVariablesMenu } from "@/components/message-variables-menu";
import {
  Button,
  Badge,
  Card,
  EmptyState,
  Field,
  Input,
  SearchInput,
  SectionHeader,
} from "@/components/trixus-library";
import { Modal } from "@/components/trixus-library";
import { DeletionConfirmDialog } from "@/components/trixus-library";
import { Switch } from "@/components/ui/switch";
import { useDisclosure } from "@/hooks/use-disclosure";
import {
  crmApi,
  quickReplyApi,
  type ApiQuickReply,
  type QuickReplyMessage,
} from "@/lib/trixus-api";
import { assertQuickReplySaved, quickReplyMessages } from "@/lib/quick-reply-sequence";
import { useChatPerms } from "@/lib/perms";
import { sortByOptionLabel } from "@/lib/sort-options";
import { usePresentedSession as useSession } from "@/lib/unified-session-runtime";
import { requiredFieldClassName, showRequiredFieldsToast } from "@/lib/required-fields";
import {
  CONNECTION_MESSAGE_VARIABLES,
  mergeMessageVariables,
} from "@/lib/message-variable-options";

const quickRepliesQueryKey = ["trixus", "quick-replies"] as const;
export function QuickRepliesPage() {
  const manualRefresh = useManualRefresh();
  const qc = useQueryClient();
  const perms = useChatPerms();
  const canCreateCatalog = perms.pode_criar_respostas_rapidas;
  const canUpdateCatalog = perms.pode_gerenciar_respostas_rapidas;
  const canReadCatalog = useSession((state) =>
    state.user?.permissions?.includes("chat.quick_replies.read"),
  );
  const canDeleteCatalog = useSession((state) =>
    state.user?.permissions?.includes("chat.quick_replies.delete"),
  );
  const editor = useDisclosure();
  const [editing, setEditing] = React.useState<ApiQuickReply | null>(null);
  const [viewing, setViewing] = React.useState<ApiQuickReply | null>(null);
  const [duplicating, setDuplicating] = React.useState<ApiQuickReply | null>(null);
  const [confirming, setConfirming] = React.useState<ApiQuickReply | null>(null);
  const [query, setQuery] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<RecordStatusFilterValue>("all");
  const {
    data: items = [],
    isLoading,
    isFetching,
    refetch: refetchReplies,
  } = useQuery({
    queryKey: quickRepliesQueryKey,
    queryFn: () => quickReplyApi.list({ scope: "catalog" }),
  });

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    const matchingItems = q
      ? items.filter((item) =>
          searchTextMatches(
            `${item.atalho} ${quickReplyMessages(item)
              .map((message) => `${message.text} ${message.attachment?.fileName ?? ""}`)
              .join(" ")}`.toLowerCase(),
            q,
          ),
        )
      : items;
    return sortByOptionLabel(
      matchingItems.filter((item) => matchesRecordStatus(item.active, statusFilter)),
      (item) => item.atalho,
    );
  }, [items, query, statusFilter]);

  const refresh = () => qc.invalidateQueries({ queryKey: quickRepliesQueryKey });
  const openNew = () => {
    setEditing(null);
    setDuplicating(null);
    setViewing(null);
    editor.show();
  };
  const openEdit = (reply: ApiQuickReply) => {
    setEditing(reply);
    setDuplicating(null);
    setViewing(null);
    editor.show();
  };
  const openDuplicate = (reply: ApiQuickReply) => {
    setDuplicating(reply);
    setEditing(null);
    setViewing(null);
    editor.show();
  };
  const openView = (reply: ApiQuickReply) => {
    setViewing(reply);
    setEditing(null);
    setDuplicating(null);
    editor.show();
  };
  const closeEditor = () => {
    editor.hide();
    setEditing(null);
    setDuplicating(null);
    setViewing(null);
  };

  return (
    <AppShell>
      <PageContainer className="py-6">
        <SectionHeader
          title="Mensagens Rápidas"
          subtitle="Atalhos que aparecem digitando / no chat."
          subtitleClassName="hidden sm:block"
          actions={
            <div className="flex justify-end gap-2">
              {canCreateCatalog && (
                <Button variant="primary" size="sm" onClick={openNew}>
                  <Plus className="h-3.5 w-3.5" /> Nova Mensagem Rápida
                </Button>
              )}
            </div>
          }
        />

        {isLoading ? (
          <Card>Carregando...</Card>
        ) : items.length === 0 ? (
          <EmptyState
            icon={<EmptyReplyIcon className="h-5 w-5" />}
            title="Nenhuma mensagem rápida"
            description={
              canCreateCatalog
                ? "Crie atalhos para respostas frequentes."
                : "Nenhum atalho cadastrado para seu atendimento."
            }
            action={
              canCreateCatalog ? (
                <Button variant="primary" size="sm" onClick={openNew}>
                  <Plus className="h-3.5 w-3.5" /> Criar primeira
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            <Card className="mb-3 p-4">
              <FilterGrid
                clearFilters={{
                  active: Boolean(query.trim() || statusFilter !== "all"),
                  onClear: () => {
                    setQuery("");
                    setStatusFilter("all");
                  },
                }}
                className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]"
              >
                <Field label="Busca">
                  <SearchInput
                    value={query}
                    onChange={setQuery}
                    placeholder="Buscar atalho ou texto..."
                  />
                </Field>
                <RecordStatusFilter value={statusFilter} onChange={setStatusFilter} />
              </FilterGrid>
            </Card>
            <RefreshContent refreshing={manualRefresh.refreshing}>
              <div className="grid gap-3 md:grid-cols-3 2xl:grid-cols-4">
                {filtered.map((reply) => (
                  <RecordCard
                    key={reply.id}
                    className="flex min-h-[166px] flex-col p-4 transition hover:border-primary/35 hover:bg-surface-1"
                  >
                    <div className="flex min-w-0 items-start gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold">/{reply.atalho.replace(/^\//, "")}</p>
                        <p className="mt-0.5 line-clamp-3 whitespace-pre-wrap break-words text-xs text-muted-foreground">
                          {previewQuickReplyText(reply.texto)}
                        </p>
                      </div>
                      <div className="ml-auto shrink-0 self-start">
                        <Badge tone={reply.active !== false ? "success" : "destructive"}>
                          {reply.active !== false ? "Ativo" : "Inativo"}
                        </Badge>
                      </div>
                    </div>

                    {((reply.messages?.length ?? 0) > 1 || reply.close_on_send) && (
                      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        {(reply.messages?.length ?? 0) > 1 && (
                          <span className="text-primary">{reply.messages!.length} mensagens</span>
                        )}
                        {reply.close_on_send && (
                          <span className="uppercase tracking-widest">Encerra conversa</span>
                        )}
                      </div>
                    )}

                    {(canReadCatalog ||
                      canCreateCatalog ||
                      canUpdateCatalog ||
                      canDeleteCatalog) && (
                      <div
                        data-record-actions
                        className="mt-auto flex min-h-11 items-end justify-end gap-1.5 border-t border-border pt-3"
                      >
                        <RecordActionGroup>
                          {canReadCatalog && (
                            <RecordAction
                              icon={<Eye />}
                              label="Visualizar"
                              ariaLabel="Visualizar"
                              onClick={() => openView(reply)}
                              success
                            />
                          )}
                          {canCreateCatalog && (
                            <RecordAction
                              icon={<Copy />}
                              label="Duplicar"
                              ariaLabel="Duplicar"
                              onClick={() => openDuplicate(reply)}
                            />
                          )}
                          {canUpdateCatalog && (
                            <RecordAction
                              icon={<Pencil />}
                              label="Editar"
                              ariaLabel="Editar"
                              onClick={() => openEdit(reply)}
                              className="action-hover-warning"
                            />
                          )}
                          {canDeleteCatalog && (
                            <RecordAction
                              icon={<Trash2 />}
                              label="Remover"
                              ariaLabel="Remover"
                              onClick={() => setConfirming(reply)}
                              danger
                            />
                          )}
                        </RecordActionGroup>
                      </div>
                    )}
                  </RecordCard>
                ))}
                {filtered.length === 0 && (
                  <Card className="p-8 text-center text-sm text-muted-foreground md:col-span-2">
                    Nenhum resultado.
                  </Card>
                )}
              </div>
            </RefreshContent>
          </>
        )}

        {(viewing || (editing ? canUpdateCatalog : canCreateCatalog)) && (
          <QuickReplyEditor
            open={editor.open}
            onClose={closeEditor}
            initial={viewing ?? editing ?? duplicating}
            clone={!!duplicating}
            readOnly={!!viewing}
            existingReplies={items}
            onSaved={() => {
              refresh();
              qc.invalidateQueries({ queryKey: ["trixus", "quick-replies", "composer"] });
              closeEditor();
            }}
          />
        )}

        <DeletionConfirmDialog
          open={!!confirming}
          resourceKey={`quick-reply:${confirming?.id ?? "none"}`}
          onOpenChange={(open) => {
            if (!open) setConfirming(null);
          }}
          loadImpact={(signal) => {
            if (!confirming) return Promise.reject(new Error("Mensagem não selecionada."));
            return quickReplyApi.deletionPreview(confirming.id, signal);
          }}
          onConfirm={({ snapshotToken, signal }) => {
            if (!confirming) return Promise.reject(new Error("Mensagem não selecionada."));
            return quickReplyApi.archive(confirming.id, snapshotToken, signal);
          }}
          onDeleted={() => {
            void refresh();
            void qc.invalidateQueries({ queryKey: ["trixus", "quick-replies", "composer"] });
            setConfirming(null);
          }}
          formatError={(error) => (error as Error).message}
        />
      </PageContainer>
    </AppShell>
  );
}

export function QuickReplyEditor({
  open,
  onClose,
  initial,
  clone = false,
  readOnly = false,
  existingReplies,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  initial: ApiQuickReply | null;
  clone?: boolean;
  readOnly?: boolean;
  existingReplies: ApiQuickReply[];
  onSaved: () => void;
}) {
  const [atalho, setAtalho] = React.useState("");
  const [messages, setMessages] = React.useState<QuickReplyMessage[]>([{ text: "" }]);
  const [closeOnSend, setCloseOnSend] = React.useState(false);
  const [active, setActive] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [shortcutError, setShortcutError] = React.useState("");
  const [requiredErrors, setRequiredErrors] = React.useState({
    shortcut: false,
    messageIndexes: [] as number[],
  });
  const [customVariables, setCustomVariables] = React.useState<
    Array<{ name: string; description: string }>
  >([]);
  const activeMessage = React.useRef(0);
  const textareas = React.useRef<Array<HTMLTextAreaElement | null>>([]);
  React.useEffect(() => {
    if (!open) return;
    let active = true;
    activeMessage.current = 0;
    void crmApi
      .listContactCustomFields("ALL")
      .then((fields) => {
        if (active)
          setCustomVariables(
            mergeMessageVariables([], fields).map(({ token, description }) => ({
              name: token.slice(2, -2),
              description,
            })),
          );
      })
      .catch(() => {
        if (active) setCustomVariables([]);
      });
    return () => {
      active = false;
    };
  }, [open]);
  const insertText = (index: number, insertedText: string) => {
    const input = textareas.current[index];
    const text = messages[index].text;
    const start = input?.selectionStart ?? text.length;
    const end = input?.selectionEnd ?? start;
    if (text.length - (end - start) + insertedText.length > 2000)
      return toast.error("A mensagem deve ter no máximo 2000 caracteres.");
    setMessages((items) =>
      items.map((item, position) =>
        position === index
          ? { ...item, text: text.slice(0, start) + insertedText + text.slice(end) }
          : item,
      ),
    );
    requestAnimationFrame(() => {
      input?.focus();
      input?.setSelectionRange(start + insertedText.length, start + insertedText.length);
    });
  };
  const insertVariable = (name: string) => {
    const index = Math.min(activeMessage.current, messages.length - 1);
    insertText(index, "{{" + name + "}}");
  };

  const duplicateShortcutError = (value: string) => {
    const shortcut = sanitizeQuickReplyShortcut(value);
    if (!shortcut) return "";
    return existingReplies.some(
      (reply) =>
        reply.id !== (initial && !clone ? initial.id : undefined) &&
        sanitizeQuickReplyShortcut(reply.atalho) === shortcut,
    )
      ? "Já existe uma mensagem rápida com este atalho."
      : "";
  };

  React.useEffect(() => {
    if (!open) return;
    setAtalho(initial ? duplicateShortcut(initial.atalho, clone) : "");
    setMessages(initial ? quickReplyMessages(initial) : [{ text: "" }]);
    setCloseOnSend(initial?.close_on_send ?? false);
    setActive(clone ? true : initial?.active !== false);
    setShortcutError("");
    setRequiredErrors({ shortcut: false, messageIndexes: [] });
  }, [clone, open, initial]);

  const save = async () => {
    if (readOnly) return;
    if (messages.length > 10) return toast.error("Número máximo de mensagens atingido");
    const shortcut = sanitizeQuickReplyShortcut(atalho);
    const content = messages
      .map((message) => message.text.trim() || message.attachment?.fileName || "")
      .join("\n")
      .slice(0, 2000);
    const attachment = messages[0]?.attachment;
    const missingMessageIndexes = messages.flatMap((message, index) =>
      !message.text.trim() && !message.attachment ? [index] : [],
    );
    const requiredFields = [
      ...(!shortcut ? ["Atalho"] : []),
      ...missingMessageIndexes.map((index) =>
        messages.length === 1 ? "Mensagem" : `Mensagem ${index + 1}`,
      ),
    ];
    if (requiredFields.length) {
      setRequiredErrors({ shortcut: !shortcut, messageIndexes: missingMessageIndexes });
      showRequiredFieldsToast(requiredFields);
      return;
    }
    if (
      messages.reduce((total, message) => total + (message.attachment?.dataUrl.length ?? 0), 0) >
      40 * 1024 * 1024
    )
      return toast.error("Os anexos da sequência excedem o limite de 30 MB.");
    const duplicateError = duplicateShortcutError(shortcut);
    if (duplicateError) {
      setShortcutError(duplicateError);
      return;
    }
    setBusy(true);
    try {
      let saved: ApiQuickReply;
      if (initial && !clone) {
        saved = await quickReplyApi.update(initial.id, {
          title: shortcut,
          shortcut,
          content,
          messages,
          departmentId: initial.departmentId,
          closeOnSend,
          active,
          attachmentFileName: attachment?.fileName ?? null,
          attachmentMimeType: attachment?.mimeType ?? null,
          attachmentSize: attachment?.size ?? null,
          attachmentDataUrl: attachment?.dataUrl ?? null,
        });
      } else {
        saved = await quickReplyApi.create({
          title: shortcut,
          shortcut,
          content,
          messages,
          departmentId: null,
          closeOnSend,
          active,
          attachmentFileName: attachment?.fileName ?? null,
          attachmentMimeType: attachment?.mimeType ?? null,
          attachmentSize: attachment?.size ?? null,
          attachmentDataUrl: attachment?.dataUrl ?? null,
        });
      }
      assertQuickReplySaved(saved, messages);
      toast.success("Salvo");
      onSaved();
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
        title="Visualizar Mensagem Rápida"
        createdAt={initial?.createdAt}
        updatedAt={initial?.updatedAt}
      >
        <ReadonlySection
          title="Dados gerais"
          rows={[
            ["Situação", active ? "Ativo" : "Inativo"],
            ["Atalho", atalho || "-"],
            ["Encerrar conversa após envio", closeOnSend ? "Sim" : "Não"],
          ]}
        />
        {messages.map((message, index) => (
          <ReadonlySection
            key={index}
            title={`Mensagem ${index + 1}`}
            rows={[
              ["Texto", <span className="whitespace-pre-wrap">{message.text || "-"}</span>],
              ["Anexo", <ReadonlyAttachment attachment={message.attachment} />],
            ]}
          />
        ))}
      </ReadonlyRecordModal>
    );
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        readOnly
          ? "Visualizar Mensagem Rápida"
          : clone
            ? "Duplicar Mensagem Rápida"
            : initial
              ? "Editar Mensagem Rápida"
              : "Nova Mensagem Rápida"
      }
      description="Atalhos curtos aceleram respostas."
      size="lg"
      footer={
        <>
          <div className="mr-auto">
            <QuickReplyFormLog
              show={!!initial && !clone}
              createdAt={initial && !clone ? initial.createdAt : undefined}
              updatedAt={initial && !clone ? initial.updatedAt : undefined}
            />
          </div>
          <Button variant="ghost" size="sm" onClick={onClose}>
            {readOnly ? "Fechar" : "Cancelar"}
          </Button>
          {!readOnly && (
            <Button
              variant="primary"
              size="sm"
              className="save-action-button"
              onClick={save}
              disabled={busy}
            >
              {busy ? "Salvando..." : registrationSaveLabel(Boolean(initial) && !clone)}
            </Button>
          )}
        </>
      }
    >
      <fieldset disabled={readOnly} className="min-w-0 space-y-3 disabled:opacity-80">
        <label className="flex min-h-7 items-center gap-2 text-sm">
          <Switch checked={active} onCheckedChange={setActive} aria-label="Ativo" />
          <span>Ativo</span>
        </label>
        <Field
          label="Atalho *"
          hint="Somente letras, números e hífen, sem barra. Ex.: bom-dia, bt2, obg"
          error={shortcutError || undefined}
        >
          <Input
            value={atalho}
            onChange={(event) => {
              const value = sanitizeQuickReplyShortcut(event.target.value);
              setAtalho(value);
              setShortcutError(duplicateShortcutError(value));
              if (value) setRequiredErrors((current) => ({ ...current, shortcut: false }));
            }}
            onBlur={() => {
              setAtalho((value) => sanitizeQuickReplyShortcut(value));
              setShortcutError(duplicateShortcutError(atalho));
            }}
            placeholder="bd"
            maxLength={40}
            aria-invalid={Boolean(shortcutError || requiredErrors.shortcut)}
            className={requiredFieldClassName(Boolean(shortcutError || requiredErrors.shortcut))}
          />
        </Field>
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-medium">
              Mensagem <span className="text-destructive">*</span>
            </p>
            <div className="flex items-center gap-1">
              <Button
                variant="outline"
                size="sm"
                disabled={busy || messages.length >= 10}
                onClick={() =>
                  setMessages((items) => (items.length >= 10 ? items : [...items, { text: "" }]))
                }
              >
                <Plus className="h-4 w-4" /> Adicionar mensagem
              </Button>
            </div>
          </div>
          {messages.length >= 10 && (
            <p className="text-xs text-destructive" role="status">
              Número máximo de mensagens atingido
            </p>
          )}
          {messages.map((message, index) => (
            <div
              key={index}
              className={`overflow-hidden rounded-xl border border-border bg-card focus-within:border-primary/50 ${requiredFieldClassName(requiredErrors.messageIndexes.includes(index))}`}
            >
              <textarea
                rows={3}
                maxLength={2000}
                value={message.text}
                disabled={busy}
                ref={(element) => {
                  textareas.current[index] = element;
                }}
                onFocus={() => {
                  activeMessage.current = index;
                }}
                aria-label={`Texto da mensagem ${index + 1}`}
                aria-required={!message.attachment}
                aria-invalid={requiredErrors.messageIndexes.includes(index)}
                onChange={(event) => {
                  setMessages((items) =>
                    items.map((item, position) =>
                      position === index ? { ...item, text: event.target.value } : item,
                    ),
                  );
                  if (event.target.value.trim())
                    setRequiredErrors((current) => ({
                      ...current,
                      messageIndexes: current.messageIndexes.filter((item) => item !== index),
                    }));
                }}
                className="block min-h-24 w-full resize-y border-0 bg-transparent px-3 py-3 text-sm outline-none"
                placeholder="Texto da mensagem ou legenda do arquivo"
              />
              <div className="flex flex-wrap items-center gap-1.5 overflow-visible rounded-b-lg border-t border-border bg-surface-1 px-2 py-1.5">
                <MessageEmojiPicker
                  disabled={busy}
                  onSelect={(emoji) => {
                    activeMessage.current = index;
                    insertText(index, emoji);
                  }}
                />
                <MessageVariablesMenu
                  disabled={busy}
                  variables={[
                    ...mergeMessageVariables(CONNECTION_MESSAGE_VARIABLES, []).map(
                      ({ token, description }) => ({ token, description }),
                    ),
                    ...customVariables.map(({ name, description }) => ({
                      token: `{{${name}}}`,
                      description,
                    })),
                  ]}
                  onSelect={(token) => {
                    activeMessage.current = index;
                    insertVariable(token.slice(2, -2));
                  }}
                />
                <MessageAttachmentMenu
                  variant="segmented"
                  attachment={message.attachment ?? null}
                  disabled={busy}
                  fileInputLabel={`Anexar arquivo à mensagem ${index + 1}`}
                  onLoadingChange={setBusy}
                  onRemove={() =>
                    setMessages((items) =>
                      items.map((item, position) =>
                        position === index ? { ...item, attachment: null } : item,
                      ),
                    )
                  }
                  onAttachment={(attachment) => {
                    setMessages((items) =>
                      items.map((item, position) =>
                        position === index ? { ...item, attachment } : item,
                      ),
                    );
                    setRequiredErrors((current) => ({
                      ...current,
                      messageIndexes: current.messageIndexes.filter((item) => item !== index),
                    }));
                  }}
                />
                <div className="ml-auto flex gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    aria-label="Remover mensagem"
                    disabled={busy || messages.length === 1}
                    onClick={() => {
                      setMessages((items) => items.filter((_, position) => position !== index));
                      setRequiredErrors((current) => ({ ...current, messageIndexes: [] }));
                    }}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </div>
          ))}
          <div className="space-y-3">
            <label className="flex cursor-pointer items-center gap-3 text-sm text-muted-foreground">
              <Switch
                checked={closeOnSend}
                onCheckedChange={setCloseOnSend}
                aria-label="Encerrar conversa"
                disabled={busy}
              />
              <span>Encerrar conversa</span>
            </label>
            <div className="flex items-stretch gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800">
              <span className="flex w-6 shrink-0 items-center justify-center [&_svg]:h-5 [&_svg]:w-5">
                <InfoTooltip label="encerrar conversa">
                  Ao enviar este atalho no chat, a conversa será encerrada automaticamente.
                </InfoTooltip>
              </span>
              <p className="font-semibold">
                Ao enviar este atalho no chat, a conversa será encerrada automaticamente.
              </p>
            </div>
          </div>
        </div>
      </fieldset>
    </Modal>
  );
}

function duplicateShortcut(value: string, clone: boolean) {
  const shortcut = sanitizeQuickReplyShortcut(value);
  if (!clone) return shortcut;
  const base = shortcut.replace(/-+$/, "");
  return base ? `${base}-copia` : "copia";
}

function sanitizeQuickReplyShortcut(value: string) {
  return value.replace(/[^\p{L}\p{N}-]/gu, "").toLocaleLowerCase("pt-BR");
}

function previewQuickReplyText(value: string) {
  const maxLength = 170;
  if (value.length <= maxLength) return value;
  return `${value.slice(0, maxLength).trimEnd()}...`;
}

function QuickReplyFormLog({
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
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  })
    .format(new Date(value))
    .replace(",", "");
}
