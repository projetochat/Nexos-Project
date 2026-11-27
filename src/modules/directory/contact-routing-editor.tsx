import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Info, Settings2 } from "lucide-react";
import { Field, Select } from "@/components/trixus-library";
import { crmApi, type ApiContactRoutingDraft } from "@/lib/trixus-api";
import { usePresentedSession } from "@/lib/unified-session-runtime";
export function ContactRoutingEditor({
  contactId,
  onChange,
  readOnly = false,
}: {
  contactId: string;
  onChange: (draft: ApiContactRoutingDraft) => void;
  readOnly?: boolean;
}) {
  const tenantId = usePresentedSession((state) => state.user?.empresaId);
  const query = useQuery({
    queryKey: ["trixus", "contact-routing", tenantId, contactId],
    queryFn: () => crmApi.contactRouting(contactId),
    refetchOnWindowFocus: false,
  });
  const [draft, setDraft] = React.useState<ApiContactRoutingDraft | null>(null);
  React.useEffect(() => {
    if (query.data)
      setDraft({
        preferredMembershipId: query.data.preferredMembershipId,
        allowVacationSubstitution: Boolean(query.data.preferredMembershipId),
        version: query.data.version,
      });
  }, [query.data]);
  function change(next: ApiContactRoutingDraft) {
    setDraft(next);
    onChange(next);
  }
  return (
    <section className="space-y-3 rounded-xl border border-border p-3">
      <div className="flex items-center gap-2">
        <Settings2 className="h-5 w-5 text-primary" />
        <div>
          <h3 className="text-sm font-semibold">Regras de atendimento</h3>
        </div>
      </div>
      {query.isPending && (
        <p role="status" className="text-sm text-text-muted">
          Carregando regras...
        </p>
      )}
      {query.isError && (
        <p role="alert" className="text-sm text-danger">
          {query.error.message}
        </p>
      )}
      {draft && query.data && (
        <>
          <fieldset disabled={readOnly} className="grid gap-3">
            <Field label="Atendente preferencial">
              <Select
                value={draft.preferredMembershipId ?? ""}
                onChange={(event) =>
                  change({
                    ...draft,
                    preferredMembershipId: event.target.value || null,
                    allowVacationSubstitution: Boolean(event.target.value),
                  })
                }
              >
                <option value="">Sem atendente preferencial</option>
                {query.data.members.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name}
                  </option>
                ))}
              </Select>
            </Field>
          </fieldset>
          <div className="flex gap-2 rounded-lg bg-blue-50 p-3 text-xs text-blue-700 dark:bg-blue-950/30 dark:text-blue-300">
            <Info className="h-4 w-4 shrink-0" />
            <span>
              O atendente preferencial tem prioridade sobre a distribuição do departamento. Durante
              férias ou ausência, será seguida a configuração do atendente substituto. Conversas já
              iniciadas e com atendente são preservadas.
            </span>
          </div>
        </>
      )}
    </section>
  );
}
