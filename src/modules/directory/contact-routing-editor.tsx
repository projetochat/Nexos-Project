import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { InfoTooltip } from "@/components/info-tooltip";
import { Select } from "@/components/trixus-library";
import { crmApi, type ApiContactRoutingDraft } from "@/lib/trixus-api";
import { usePresentedSession } from "@/lib/unified-session-runtime";
export function ContactRoutingEditor({
  contactId,
  onChange,
  readOnly = false,
  initialDraft,
}: {
  contactId: string;
  onChange: (draft: ApiContactRoutingDraft) => void;
  readOnly?: boolean;
  initialDraft?: ApiContactRoutingDraft;
}) {
  const fieldId = React.useId();
  const tenantId = usePresentedSession((state) => state.user?.empresaId);
  const query = useQuery({
    queryKey: ["trixus", "contact-routing", tenantId, contactId],
    queryFn: () => crmApi.contactRouting(contactId),
    refetchOnWindowFocus: false,
  });
  const [draft, setDraft] = React.useState<ApiContactRoutingDraft | null>(initialDraft ?? null);
  React.useEffect(() => {
    if (initialDraft) setDraft(initialDraft);
    else if (query.data)
      setDraft({
        preferredMembershipId: query.data.preferredMembershipId,
        allowVacationSubstitution: Boolean(query.data.preferredMembershipId),
        version: query.data.version,
      });
  }, [query.data, initialDraft]);
  function change(next: ApiContactRoutingDraft) {
    setDraft(next);
    onChange(next);
  }
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5">
        <label htmlFor={fieldId} className="text-sm text-muted-foreground">
          Atendente preferencial
        </label>
        <InfoTooltip label="Atendente preferencial">
          O atendente preferencial tem prioridade sobre a distribuição do departamento. Durante
          férias ou ausência, será seguida a configuração do atendente substituto. Conversas já
          iniciadas e com atendente são preservadas.
        </InfoTooltip>
      </div>
      {query.isPending && !draft && (
        <p role="status" className="text-sm text-text-muted">
          Carregando atendente preferencial...
        </p>
      )}
      {query.isError && (
        <p role="alert" className="text-sm text-danger">
          {query.error.message}
        </p>
      )}
      {draft && query.data && (
        <Select
          id={fieldId}
          disabled={readOnly}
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
      )}
    </div>
  );
}
