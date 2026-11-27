import { registrationSaveLabel } from "@/lib/registration-button";
import { sanitizeServiceHourDraft, formatServiceHourDraft } from "@/lib/time-input";
import { displayDateTime } from "@/lib/format";
import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Pencil, Trash2 } from "lucide-react";
import { DeletionConfirmDialog } from "./deletion-confirm-dialog";
import { Button, Field, Input } from "./ui-kit";
import { Modal } from "./modal";
import { GreetingMessageEditor } from "./greeting-message-editor";
import { schedulesApi, type QuickReplyAttachment } from "@/lib/trixus-api";
import { scheduleWritePayload, type ApiSchedule } from "@/lib/schedule-types";
import {
  pendingConversationSchedules,
  toLocalDateTimeInput,
  scheduleDateSuggestions,
} from "@/lib/schedule-message";
import {
  CONNECTION_MESSAGE_VARIABLES,
  mergeMessageVariables,
} from "@/lib/message-variable-options";
import { onRealtimeEvent } from "@/lib/realtime/client";
import { requiredFieldClassName, showRequiredFieldsToast } from "@/lib/required-fields";

export function ScheduleMessageModal({
  open,
  onClose,
  conversationId,
  initialContent,
  identifier,
  customFields = [],
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  conversationId: string;
  initialContent: string;
  identifier: string;
  customFields?: Array<{ label: string; variableKey: string; table?: "CONTACTS" | "CUSTOMERS" }>;
  onSaved?: (mode: "create" | "edit") => void | Promise<void>;
}) {
  const queryClient = useQueryClient();
  const [content, setContent] = React.useState(initialContent);
  const [attachment, setAttachment] = React.useState<QuickReplyAttachment | null>(null);
  const [scheduleDate, setScheduleDate] = React.useState("");
  const [scheduleTime, setScheduleTime] = React.useState("");
  const [customDateTime, setCustomDateTime] = React.useState(false);
  const [suggestionClock, setSuggestionClock] = React.useState(() => new Date());
  const normalizedScheduleTime = formatServiceHourDraft(scheduleTime);
  const validScheduleTime = /^([01]\d|2[0-3]):[0-5]\d$/.test(normalizedScheduleTime);
  const scheduleAt =
    scheduleDate && validScheduleTime ? `${scheduleDate}T${normalizedScheduleTime}` : "";
  const setScheduleAt = React.useCallback((value: string) => {
    const [date = "", time = ""] = value.split("T");
    setScheduleDate(date);
    setScheduleTime(time);
  }, []);
  const suggestions = React.useMemo(
    () => scheduleDateSuggestions(suggestionClock),
    [suggestionClock],
  );

  React.useEffect(() => {
    if (!open) return;
    setSuggestionClock(new Date());
    const timer = window.setInterval(() => setSuggestionClock(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, [open]);
  const [editing, setEditing] = React.useState<ApiSchedule | null>(null);
  const [removing, setRemoving] = React.useState<ApiSchedule | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [requiredErrors, setRequiredErrors] = React.useState({
    message: false,
    scheduleAt: false,
  });

  const schedules = useQuery({
    queryKey: ["trixus", "schedules", "conversation", conversationId],
    queryFn: () => schedulesApi.list({ conversationId }),
    enabled: open,
    refetchInterval: open ? 15_000 : false,
    refetchOnWindowFocus: "always",
  });
  const conversationSchedules = React.useMemo(
    () => pendingConversationSchedules(schedules.data ?? [], conversationId),
    [conversationId, schedules.data],
  );

  React.useEffect(() => {
    if (!open) return;
    return onRealtimeEvent((event) => {
      if (event.event === "schedule.updated") {
        void queryClient.invalidateQueries({ queryKey: ["trixus", "schedules"] });
      }
    });
  }, [open, queryClient]);

  const variables = React.useMemo(
    () => mergeMessageVariables(CONNECTION_MESSAGE_VARIABLES, customFields),
    [customFields],
  );

  React.useEffect(() => {
    if (!open) return;
    setEditing(null);
    setRemoving(null);
    setContent(initialContent);
    setAttachment(null);
    setScheduleAt("");
    setCustomDateTime(false);
    setError("");
    setRequiredErrors({ message: false, scheduleAt: false });
  }, [initialContent, open, setScheduleAt]);

  const resetForm = React.useCallback(() => {
    setEditing(null);
    setContent(initialContent);
    setAttachment(null);
    setScheduleAt("");
    setCustomDateTime(false);
    setError("");
    setRequiredErrors({ message: false, scheduleAt: false });
  }, [initialContent, setScheduleAt]);

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["trixus", "schedules"] });
  };

  const save = async () => {
    const trimmedContent = content.trim();
    const nextRequiredErrors = {
      message: !trimmedContent && !attachment,
      scheduleAt: !scheduleDate || !scheduleTime,
    };
    if (nextRequiredErrors.message || nextRequiredErrors.scheduleAt) {
      setRequiredErrors(nextRequiredErrors);
      showRequiredFieldsToast([
        ...(nextRequiredErrors.message ? ["Mensagem ou anexo"] : []),
        ...(nextRequiredErrors.scheduleAt ? ["Data e horário"] : []),
      ]);
      return;
    }
    if (!validScheduleTime) {
      setError("Informe um horário válido entre 00:00 e 23:59.");
      return;
    }
    if (trimmedContent.length > 1000) {
      setError("A mensagem deve ter no máximo 1000 caracteres.");
      return;
    }
    const date = new Date(scheduleAt);
    if (!Number.isFinite(date.getTime()) || date <= new Date()) {
      setError("Escolha um horário futuro.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const mode = editing ? "edit" : "create";
      await schedulesApi.save(
        editing
          ? scheduleWritePayload({
              ...editing,
              content: trimmedContent,
              scheduledAt: date.toISOString(),
              attachment,
              attachmentName: attachment?.fileName ?? null,
            })
          : {
              id: crypto.randomUUID(),
              origin: "CHAT",
              identifier,
              type: "message",
              title: "Mensagem agendada",
              destination: "Conversa atual",
              scheduledAt: date.toISOString(),
              recurrence: "once",
              delivery: true,
              status: "pending",
              connectionId: "",
              departmentId: "",
              content: trimmedContent,
              recipientIds: [],
              recipients: [],
              recurrenceDays: [],
              recurrenceLimit: "",
              recurrenceUntil: "",
              assignedMembershipId: "",
              attachment,
              attachmentName: attachment?.fileName ?? null,
              conversationId,
            },
      );
      await refresh();
      await onSaved?.(mode);
      resetForm();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível salvar o agendamento.");
    } finally {
      setBusy(false);
    }
  };

  const close = () => {
    if (busy) return;
    resetForm();
    onClose();
  };

  const scheduleFormatInvalid = Boolean(scheduleTime) && !validScheduleTime;
  const scheduleTimeInvalid =
    scheduleFormatInvalid ||
    (Boolean(scheduleAt) &&
      (!Number.isFinite(new Date(scheduleAt).getTime()) ||
        new Date(scheduleAt).getTime() <= Date.now()));

  return (
    <>
      <Modal open={open} onClose={close} title="Agendar Mensagem" size="xl" closeOnBackdrop={!busy}>
        <div className="grid min-w-0 gap-5 lg:grid-cols-2">
          <form
            className="min-w-0 space-y-4 rounded-xl border border-border p-4"
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            <div>
              <h4 className="font-semibold">{editing ? "Editar Agendamento" : "Nova Mensagem"}</h4>
            </div>
            <Field label="Mensagem *">
              <GreetingMessageEditor
                value={content}
                attachment={attachment}
                variables={variables}
                disabled={busy}
                invalid={requiredErrors.message || content.trim().length > 1000}
                placeholder="Escreva a mensagem"
                showEmoji
                attachmentLayout="segmented"
                onChange={(nextContent, nextAttachment) => {
                  setContent(nextContent);
                  setAttachment(nextAttachment);
                  if (nextContent.trim() || nextAttachment)
                    setRequiredErrors((current) => ({ ...current, message: false }));
                  setError("");
                }}
              />
            </Field>
            <Field label="Data e horário *" asLabel={false}>
              <div
                className="grid grid-cols-2 gap-2"
                role="group"
                aria-label="Sugestões de horário"
              >
                {suggestions.map((suggestion) => {
                  const value = toLocalDateTimeInput(suggestion.toISOString());
                  const selected = !customDateTime && scheduleAt === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={selected}
                      aria-label={displayDateTime(suggestion.toISOString())}
                      title={displayDateTime(suggestion.toISOString())}
                      disabled={busy}
                      className={`flex min-w-0 w-full items-center justify-between gap-2 whitespace-nowrap rounded-lg border px-3 py-2.5 text-left text-sm transition ${selected ? "border-primary bg-primary/10 text-primary" : "border-border bg-card hover:bg-surface-2"}`}
                      onClick={() => {
                        if (suggestion.getTime() <= Date.now()) {
                          setSuggestionClock(new Date());
                          setError("Escolha um horário futuro.");
                          return;
                        }
                        setScheduleAt(value);
                        setCustomDateTime(false);
                        setRequiredErrors((current) => ({ ...current, scheduleAt: false }));
                        setError("");
                      }}
                    >
                      <span className="min-w-0 truncate">
                        <span className="sm:hidden">
                          {suggestion.toLocaleDateString("pt-BR", {
                            day: "2-digit",
                            month: "2-digit",
                          })}
                        </span>
                        <span className="hidden sm:inline">
                          {suggestion
                            .toLocaleDateString("pt-BR", {
                              weekday: "long",
                              day: "2-digit",
                              month: "2-digit",
                            })
                            .replace(",", "")}
                        </span>
                      </span>
                      <span className="shrink-0 font-medium">{value.slice(11)}</span>
                    </button>
                  );
                })}
                <button
                  type="button"
                  aria-expanded={customDateTime}
                  disabled={busy}
                  className={`flex min-w-0 w-full items-center gap-2 rounded-lg border px-3 py-2.5 text-left text-sm ${customDateTime ? "border-primary bg-primary/10 text-primary" : "border-border bg-card hover:bg-surface-2"}`}
                  onClick={() => {
                    setCustomDateTime(true);
                    if (!scheduleDate && !scheduleTime && suggestions[0])
                      setScheduleAt(toLocalDateTimeInput(suggestions[0].toISOString()));
                    setError("");
                  }}
                >
                  <CalendarClock className="h-4 w-4 shrink-0" />
                  Escolher data e hora
                </button>
                {customDateTime && (
                  <div className="col-span-2 grid min-w-0 grid-cols-2 gap-3">
                    <Field label="Data *">
                      <Input
                        type="date"
                        aria-label="Data do agendamento"
                        value={scheduleDate}
                        disabled={busy}
                        onChange={(event) => {
                          setScheduleDate(event.target.value);
                          setRequiredErrors((current) => ({ ...current, scheduleAt: false }));
                          setError("");
                        }}
                        aria-invalid={requiredErrors.scheduleAt || scheduleTimeInvalid}
                        className={`block w-full min-w-0 max-w-full bg-card ${requiredFieldClassName(requiredErrors.scheduleAt || scheduleTimeInvalid)}`}
                      />
                    </Field>
                    <Field label="Hora *">
                      <Input
                        type="text"
                        inputMode="numeric"
                        placeholder="00:00"
                        maxLength={5}
                        aria-label="Hora do agendamento"
                        value={scheduleTime}
                        onBlur={(event) =>
                          setScheduleTime(formatServiceHourDraft(event.target.value))
                        }
                        disabled={busy}
                        onChange={(event) => {
                          setScheduleTime(sanitizeServiceHourDraft(event.target.value));
                          setRequiredErrors((current) => ({ ...current, scheduleAt: false }));
                          setError("");
                        }}
                        aria-invalid={requiredErrors.scheduleAt || scheduleTimeInvalid}
                        className={`block w-full min-w-0 max-w-full bg-card ${requiredFieldClassName(requiredErrors.scheduleAt || scheduleTimeInvalid)}`}
                      />
                    </Field>
                  </div>
                )}
              </div>
            </Field>
            {scheduleTimeInvalid && (
              <p role="alert" className="text-xs text-destructive">
                {scheduleFormatInvalid
                  ? "Informe um horário válido entre 00:00 e 23:59."
                  : "Escolha um horário futuro."}
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              A mensagem digitada será enviada na data escolhida.
            </p>
            {error && (
              <p role="alert" className="text-xs text-destructive">
                {error}
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={editing ? resetForm : close}
                disabled={busy}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                variant="primary"
                className={editing ? "save-action-button" : undefined}
                disabled={
                  busy || (!content.trim() && !attachment) || !scheduleAt || scheduleTimeInvalid
                }
              >
                {busy ? "Salvando..." : editing ? registrationSaveLabel(true) : "Agendar"}
              </Button>
            </div>
          </form>

          <section className="min-w-0 rounded-xl border border-border p-4">
            <div className="mb-3 flex items-center justify-between gap-3">
              <div>
                <h4 className="font-semibold">Mensagens Agendadas</h4>
              </div>
              <CalendarClock className="h-5 w-5 shrink-0 text-primary" />
            </div>
            <div className="max-h-[28rem] space-y-2 overflow-y-auto pr-1">
              {schedules.isLoading && (
                <p className="py-8 text-center text-sm text-muted-foreground">Carregando...</p>
              )}
              {schedules.isError && (
                <p
                  role="alert"
                  className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-4 text-sm text-destructive"
                >
                  Não foi possível carregar as mensagens agendadas.
                </p>
              )}
              {!schedules.isLoading && !schedules.isError && conversationSchedules.length === 0 && (
                <p className="rounded-lg border border-dashed border-border px-3 py-8 text-center text-sm text-muted-foreground">
                  Nenhuma mensagem agendada para esta conversa.
                </p>
              )}
              {conversationSchedules.map((item) => (
                <article key={item.id} className="rounded-lg border border-border bg-surface-1 p-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 whitespace-pre-wrap text-sm text-foreground">
                        {item.content}
                      </p>
                      <p className="mt-2 text-xs text-muted-foreground">
                        {displayDateTime(item.scheduledAt, {
                          dateStyle: "short",
                          timeStyle: "short",
                        })}
                      </p>
                      {item.attachmentName && (
                        <p
                          className="mt-1 truncate text-xs text-muted-foreground"
                          title={item.attachmentName}
                        >
                          Anexo: {item.attachmentName}
                        </p>
                      )}
                      {item.executionStatus === "FAILED" && (
                        <p className="mt-2 rounded-md bg-destructive/10 px-2 py-1 text-xs text-destructive">
                          Falha no envio
                          {item.lastError ? `: ${item.lastError}` : "."}
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        title="Editar agendamento"
                        aria-label="Editar agendamento"
                        onClick={() => {
                          setEditing(item);
                          setContent(item.content);
                          setAttachment(item.attachment ?? null);
                          setScheduleAt(toLocalDateTimeInput(item.scheduledAt));
                          setCustomDateTime(true);
                          setError("");
                        }}
                        disabled={
                          busy ||
                          (item.executionStatus != null && item.executionStatus !== "PENDING")
                        }
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="trash-action"
                        title="Excluir agendamento"
                        aria-label="Excluir agendamento"
                        onClick={() => setRemoving(item)}
                        disabled={busy}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </section>
        </div>
      </Modal>
      <DeletionConfirmDialog
        open={!!removing}
        resourceKey={`conversation-schedule:${removing?.id ?? "none"}`}
        variant="compact"
        compactDescription="Deseja realmente excluir esta mensagem agendada?"
        confirmLabel="Excluir"
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setRemoving(null);
        }}
        loadImpact={(signal) => {
          if (!removing) return Promise.reject(new Error("Agendamento não selecionado."));
          return schedulesApi.deletionImpact(removing.id, signal);
        }}
        onConfirm={({ snapshotToken, signal }) => {
          if (!removing) return Promise.reject(new Error("Agendamento não selecionado."));
          return schedulesApi.remove(removing.id, snapshotToken, signal);
        }}
        onDeleted={() => {
          if (editing?.id === removing?.id) resetForm();
          setRemoving(null);
          void refresh();
        }}
        formatError={(cause) =>
          cause instanceof Error ? cause.message : "Não foi possível excluir o agendamento."
        }
      />
    </>
  );
}
