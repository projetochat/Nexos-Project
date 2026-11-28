import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUp,
  CircleDot,
  Clock3,
  Info,
  Layers,
  ListOrdered,
  RefreshCw,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { ReadonlySection, Button } from "@/components/trixus-library";
import { Switch } from "@/components/ui/switch";
import { organizationApi } from "@/lib/trixus-api";
import { usePresentedSession } from "@/lib/unified-session-runtime";

export type DepartmentRoutingConfiguration = Awaited<
  ReturnType<typeof organizationApi.departmentRouting>
>;
const choices = [
  {
    id: "free",
    title: "Livre",
    description: "Qualquer atendente elegível pode iniciar ou assumir a conversa.",
    icon: Users,
  },
  {
    id: "sequential",
    title: "Sequencial",
    description: "As novas conversas entram em rodízio entre os atendentes elegíveis.",
    icon: RefreshCw,
  },
  {
    id: "availability",
    title: "Disponibilidade",
    description: "Encaminha para o atendente elegível com menor carga no momento.",
    icon: Clock3,
  },
  {
    id: "manual",
    title: "Manual / Fila",
    description: "A conversa entra em fila para escolha manual do atendente.",
    icon: Layers,
  },
] as const;
export function DepartmentRoutingEditor({
  departmentId,
  readOnly = false,
  onSaveReady,
}: {
  departmentId: string;
  readOnly?: boolean;
  onSaveReady?: (save: (() => Promise<void>) | null) => void;
}) {
  const tenantId = usePresentedSession((state) => state.user?.empresaId);
  const queryClient = useQueryClient();
  const key = ["trixus", "department-routing", tenantId, departmentId];
  const query = useQuery({
    queryKey: key,
    queryFn: () => organizationApi.departmentRouting(departmentId),
    refetchOnWindowFocus: false,
  });
  const [form, setForm] = React.useState<DepartmentRoutingConfiguration | null>(null);
  const [error, setError] = React.useState("");
  React.useEffect(() => {
    if (query.data) {
      setForm(query.data);
      setError("");
    }
  }, [query.data]);
  const save = useMutation({
    mutationFn: () => {
      if (!form) throw new Error("Distribuição não carregada.");
      return organizationApi.updateDepartmentRouting(departmentId, {
        mode: form.mode,
        onlineOnly: form.onlineOnly,
        participantIds: form.participantIds,
        version: form.version,
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: key });
      if (!onSaveReady) toast.success("Distribuição salva.");
    },
    onError: (error: Error) => setError(error.message),
  });
  const saveRouting = save.mutateAsync;
  React.useEffect(() => {
    onSaveReady?.(async () => {
      if (!form || !query.data) throw new Error("Aguarde o carregamento da distribuição.");
      const changed =
        form.mode !== query.data.mode ||
        form.onlineOnly !== query.data.onlineOnly ||
        JSON.stringify(form.participantIds) !== JSON.stringify(query.data.participantIds);
      if (changed) await saveRouting();
    });
    return () => onSaveReady?.(null);
  }, [form, query.data, onSaveReady, saveRouting]);
  if (query.isPending)
    return (
      <p role="status" className="text-sm text-text-muted">
        Carregando distribuição...
      </p>
    );
  if (query.isError)
    return (
      <p role="alert" className="text-sm text-danger">
        {query.error.message}
      </p>
    );
  if (!form) return null;
  const dirty = Boolean(
    query.data &&
    (form.mode !== query.data.mode ||
      form.onlineOnly !== query.data.onlineOnly ||
      JSON.stringify(form.participantIds) !== JSON.stringify(query.data.participantIds)),
  );
  return (
    <div className="space-y-3">
      <DepartmentRoutingFields
        form={form}
        setForm={setForm}
        readOnly={readOnly || save.isPending}
      />
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      {!readOnly && !onSaveReady && (
        <div className="flex justify-end">
          <Button
            variant="primary"
            size="sm"
            disabled={!dirty || save.isPending}
            onClick={() => {
              setError("");
              save.mutate();
            }}
          >
            Salvar distribuição
          </Button>
        </div>
      )}
    </div>
  );
}
export function DepartmentRoutingFields({
  form,
  setForm,
  readOnly = false,
}: {
  form: DepartmentRoutingConfiguration;
  setForm: React.Dispatch<React.SetStateAction<DepartmentRoutingConfiguration | null>>;
  readOnly?: boolean;
}) {
  const selected = form.participantIds
    .map((id) => form.members.find((member) => member.id === id))
    .filter((member): member is DepartmentRoutingConfiguration["members"][number] =>
      Boolean(member),
    );
  function move(id: string, direction: number) {
    setForm((current) => {
      if (!current) return current;
      const ids = [...current.participantIds],
        index = ids.indexOf(id),
        target = index + direction;
      if (index < 0 || target < 0 || target >= ids.length) return current;
      [ids[index], ids[target]] = [ids[target], ids[index]];
      return { ...current, participantIds: ids };
    });
  }
  if (readOnly)
    return (
      <ReadonlySection
        title="Distribuição"
        rows={[
          ["Método", choices.find((choice) => choice.id === form.mode)?.title || form.mode],
          ["Apenas atendentes online", form.onlineOnly ? "Sim" : "Não"],
          ["Participantes", selected.map((member) => member.name).join(", ") || "Nenhum"],
          [
            "Ordem do rodízio",
            selected.map((member, index) => `${index + 1}. ${member.name}`).join("; ") || "-",
          ],
        ]}
      />
    );
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex gap-3 rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm dark:border-blue-900 dark:bg-blue-950/30">
          <Info className="h-5 w-5 shrink-0 text-blue-600" />
          <div>
            <p className="font-semibold">Regra de prioridade</p>
            <p className="mt-1 text-xs text-text-muted">
              O atendente preferencial do contato tem prioridade sobre o método do departamento. Em
              férias, aplica-se a suplência autorizada.
            </p>
          </div>
        </div>
        <div className="flex gap-3 rounded-xl border border-border p-3 text-sm">
          <ListOrdered className="h-5 w-5 shrink-0 text-primary" />
          <div>
            <p className="font-semibold">Resumo da lógica</p>
            <ol className="mt-1 list-inside list-decimal text-xs text-text-muted">
              <li>Atendente preferencial</li>
              <li>Modo férias e suplência</li>
              <li>Distribuição do departamento</li>
              <li>Fila de espera</li>
            </ol>
          </div>
        </div>
      </div>
      <fieldset disabled={readOnly} className="space-y-3">
        <legend className="mb-2 text-sm font-semibold">Método de distribuição</legend>
        <div
          className="grid gap-3 sm:grid-cols-2"
          role="radiogroup"
          aria-label="Método de distribuição"
        >
          {choices.map(({ id, title, description, icon: Icon }) => (
            <label
              key={id}
              className={`flex cursor-pointer items-start gap-2 rounded-lg border p-2.5 text-left transition hover:border-primary/60 ${form.mode === id ? "border-primary bg-primary/5 ring-1 ring-primary" : "border-border"}`}
            >
              <input
                type="radio"
                name="department-distribution"
                value={id}
                checked={form.mode === id}
                onChange={() => setForm({ ...form, mode: id })}
                className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
              />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-xs font-semibold">
                  <Icon className="h-4 w-4 shrink-0 text-primary" />
                  {title}
                </span>
                <span className="mt-1 block text-xs text-text-muted">{description}</span>
              </span>
            </label>
          ))}
        </div>
        <label className="flex items-center justify-between gap-3 rounded-xl border border-border p-3">
          <span>
            <span className="block text-sm font-semibold">Apenas atendentes online</span>
            <span className="block text-xs text-text-muted">
              Somente atendentes online participarão da distribuição automática.
            </span>
          </span>
          <Switch
            checked={form.onlineOnly}
            onCheckedChange={(onlineOnly) => setForm({ ...form, onlineOnly })}
          />
        </label>
        <section className="rounded-xl border border-border p-3">
          <h3 className="text-sm font-semibold">Fila de distribuição</h3>
          <p className="mb-3 text-xs text-text-muted">
            Selecione os atendentes deste departamento que participarão da distribuição.
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            {form.members.map((member) => (
              <label
                key={member.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-border p-3"
              >
                <span className="text-sm">{member.name}</span>
                <Switch
                  aria-label={member.name}
                  checked={form.participantIds.includes(member.id)}
                  onCheckedChange={(checked) =>
                    setForm(
                      (current) =>
                        current && {
                          ...current,
                          participantIds: checked
                            ? [...current.participantIds, member.id]
                            : current.participantIds.filter((id) => id !== member.id),
                        },
                    )
                  }
                />
              </label>
            ))}
          </div>
          {!form.members.length && (
            <p className="text-sm text-text-muted">
              Nenhum atendente ativo vinculado ao departamento.
            </p>
          )}
        </section>
        {form.mode === "sequential" && selected.length > 0 && (
          <section className="rounded-xl border border-border p-3">
            <h3 className="mb-2 text-sm font-semibold">Ordem atual do rodízio</h3>
            <ol className="space-y-2">
              {selected.map((member, index) => (
                <li key={member.id} className="flex items-center gap-2 text-sm">
                  <span className="text-text-muted">{index + 1}.</span>
                  <span className="flex-1">{member.name}</span>
                  <Button
                    size="icon"
                    variant="ghost"
                    disabled={index === 0}
                    aria-label={`Mover ${member.name} para cima`}
                    onClick={() => move(member.id, -1)}
                  >
                    <ArrowUp className="h-4 w-4" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    disabled={index === selected.length - 1}
                    aria-label={`Mover ${member.name} para baixo`}
                    onClick={() => move(member.id, 1)}
                  >
                    <ArrowDown className="h-4 w-4" />
                  </Button>
                </li>
              ))}
            </ol>
          </section>
        )}
      </fieldset>
    </div>
  );
}
