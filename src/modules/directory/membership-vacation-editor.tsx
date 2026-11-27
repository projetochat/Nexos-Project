import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, Info, TriangleAlert } from "lucide-react";
import { ReadonlySection, DateInput, Field, Select } from "@/components/trixus-library";
import { Switch } from "@/components/ui/switch";
import { organizationApi, type ApiVacationDraft } from "@/lib/trixus-api";
import { taskLocalDateTime, taskDayBoundary } from "@/lib/task-management";
import { usePresentedSession } from "@/lib/unified-session-runtime";
export function MembershipVacationEditor({
  membershipId,
  onChange,
  readOnly = false,
}: {
  membershipId: string;
  onChange: (draft: ApiVacationDraft, valid: boolean, error?: string) => void;
  readOnly?: boolean;
}) {
  const tenantId = usePresentedSession((state) => state.user?.empresaId);
  const query = useQuery({
    queryKey: ["trixus", "membership-vacation", tenantId, membershipId],
    queryFn: () => organizationApi.userVacation(membershipId),
    refetchOnWindowFocus: false,
  });
  const [draft, setDraft] = React.useState<ApiVacationDraft | null>(null);
  const [start, setStart] = React.useState(""),
    [end, setEnd] = React.useState("");
  React.useEffect(() => {
    if (query.data) {
      const { members: _members, timezone: _timezone, ...saved } = query.data;
      if (saved.version === 0) saved.preservePreferredSignature = false;
      setDraft(saved);
      setStart(
        saved.startsAt ? taskLocalDateTime(saved.startsAt, query.data.timezone).slice(0, 10) : "",
      );
      setEnd(saved.endsAt ? taskLocalDateTime(saved.endsAt, query.data.timezone).slice(0, 10) : "");
    }
  }, [query.data]);
  function change(next: ApiVacationDraft, nextStart = start, nextEnd = end) {
    setDraft(next);
    setStart(nextStart);
    setEnd(nextEnd);
    let startsAt: string | null = null,
      endsAt: string | null = null;
    try {
      if (nextStart) startsAt = taskDayBoundary(nextStart, query.data!.timezone);
      if (nextEnd) {
        const tomorrow = new Date(`${nextEnd}T12:00:00Z`);
        tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
        endsAt = new Date(
          Date.parse(taskDayBoundary(tomorrow.toISOString().slice(0, 10), query.data!.timezone)) -
            1,
        ).toISOString();
      }
    } catch {
      /* Keep an incomplete draft invalid until corrected. */
    }
    const today = taskLocalDateTime(new Date().toISOString(), query.data!.timezone).slice(0, 10);
    let error: string | undefined;
    if (next.enabled) {
      if (!next.substituteMembershipId) error = "Selecione o atendente substituto.";
      else if (!nextStart || !nextEnd) error = "Preencha o período inicial e o período final.";
      else if (nextEnd < nextStart)
        error = "O período final não pode ser anterior ao período inicial.";
      else if (nextStart < today) error = "O período inicial não pode ser anterior a hoje.";
      else if (!startsAt || !endsAt) error = "Informe datas válidas para o período.";
    }
    onChange({ ...next, startsAt, endsAt, redirectNewConversations: true }, !error, error);
  }
  if (readOnly)
    return query.isPending ? (
      <p role="status">Carregando modo férias...</p>
    ) : query.isError ? (
      <p
        role="alert"
        className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
      >
        {query.error.message}
      </p>
    ) : draft && query.data ? (
      <ReadonlySection
        title="Modo férias e ausência"
        rows={[
          ["Situação", draft.enabled ? "Ativado" : "Desativado"],
          ...(draft.enabled
            ? [
                [
                  "Atendente substituto",
                  query.data.members.find((member) => member.id === draft.substituteMembershipId)
                    ?.name || "-",
                ],
                ["Período inicial", start ? start.split("-").reverse().join("/") : "-"],
                ["Período final", end ? end.split("-").reverse().join("/") : "-"],
                [
                  "Manter assinatura do atendente preferencial",
                  draft.preservePreferredSignature ? "Sim" : "Não",
                ],
                ["Fuso horário", query.data.timezone],
              ]
            : []),
        ]}
      />
    ) : null;
  return (
    <section className="space-y-3 rounded-xl border border-border p-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2 font-semibold text-text-primary">
          <CalendarDays className="h-5 w-5 shrink-0 text-blue-700 dark:text-blue-300" />
          <span>Modo férias e ausência</span>
        </div>
        {draft && (
          <label className="flex shrink-0 items-center gap-2">
            <Switch
              aria-label="Modo férias"
              disabled={readOnly}
              checked={draft.enabled}
              onCheckedChange={(enabled) => change({ ...draft, enabled })}
            />
            <span className="text-sm text-text-muted">{draft.enabled ? "Ativado" : "Ativar"}</span>
          </label>
        )}
      </div>
      {query.isPending && (
        <p role="status" className="text-sm text-text-muted">
          Carregando modo férias...
        </p>
      )}
      {query.isError && (
        <div
          role="alert"
          className="mt-3 flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
        >
          <TriangleAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{query.error.message}</span>
        </div>
      )}

      {draft?.enabled && query.data && (
        <fieldset disabled={readOnly} className="space-y-3">
          <fieldset disabled={!draft.enabled} className="grid gap-3 sm:grid-cols-3">
            <Field label="Atendente substituto *">
              <Select
                value={draft.substituteMembershipId ?? ""}
                required={draft.enabled}
                onChange={(event) =>
                  change({ ...draft, substituteMembershipId: event.target.value || null })
                }
              >
                <option value="">Selecione o atendente substituto</option>
                {query.data.members.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Período inicial *">
              <DateInput
                value={start}
                readOnly={readOnly}
                onChange={(value) => change(draft, value, end)}
              />
            </Field>
            <Field label="Período final *">
              <DateInput
                value={end}
                readOnly={readOnly}
                onChange={(value) => change(draft, start, value)}
              />
            </Field>
          </fieldset>
          <div>
            <label className="flex items-center gap-2">
              <Switch
                disabled={!draft.enabled}
                checked={draft.preservePreferredSignature}
                onCheckedChange={(preservePreferredSignature) =>
                  change({ ...draft, preservePreferredSignature })
                }
              />
              <span className="text-sm">Manter assinatura do atendente preferencial</span>
            </label>
          </div>
          <p className="text-xs text-text-muted">Fuso horário: {query.data.timezone}</p>
        </fieldset>
      )}
      <div
        role="note"
        className="flex items-center gap-2 rounded-lg bg-blue-50 px-3 py-2 text-xs text-blue-700 dark:bg-blue-950/30 dark:text-blue-300"
      >
        <Info className="h-4 w-4 shrink-0" />
        <span>
          Durante o período, novas conversas elegíveis poderão ser direcionadas ao atendente
          substituto. O autor real das mensagens permanece registrado.
        </span>
      </div>
    </section>
  );
}
