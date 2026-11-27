import { settingsRestoredMessage } from "@/lib/settings-restored-message";
import * as React from "react";
import { toast } from "sonner";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  TriangleAlert,
  Clock,
  Save,
  RotateCcw,
  Info,
  Play,
  PauseCircle,
  Clock3,
  UserPlus,
} from "lucide-react";
import { Card, Button } from "./ui-kit";
import { useQueuePrefs } from "@/lib/queue-prefs";
import { Switch } from "./ui/switch";
import { apiRequest } from "@/lib/trixus-api";
import {
  usePresentedSession,
  captureUnifiedSessionRequestGuard,
} from "@/lib/unified-session-runtime";
type Limits = { enabled: boolean; agentMinutes: number | null; supervisionMinutes: number | null };
type Configuration = {
  enabled: boolean;
  popupIntervalMinutes: number | null;
  queues: Record<string, Limits>;
};
type Settings = { revision: number; configuration: Configuration };
export function ChatWaitingSettingsPage() {
  const user = usePresentedSession((s) => s.user);
  const client = useQueryClient();
  const queueNames = useQueuePrefs();
  const key = ["trixus", "chat-waiting-configuration", user?.empresaId, user?.id];
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => apiRequest<Settings>("/chat/waiting/configuration", { signal }),
    enabled: !!user?.permissions?.includes("chat.configure"),
  });
  const [base, setBase] = React.useState<Settings | null>(null);
  const [draft, setDraft] = React.useState<Configuration | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  React.useEffect(() => {
    if (query.data) {
      setBase(query.data);
      setDraft(structuredClone(query.data.configuration));
    }
  }, [query.data]);
  const dirty = !!base && JSON.stringify(draft) !== JSON.stringify(base.configuration);
  async function save(reset = false) {
    if (!base || busy) return;
    if (reset) {
      setDraft({
        enabled: draft?.enabled ?? false,
        popupIntervalMinutes: null,
        queues: Object.fromEntries(
          Object.keys(base.configuration.queues).map((id) => [
            id,
            { enabled: false, agentMinutes: null, supervisionMinutes: null },
          ]),
        ),
      });
      setError("");
      toast.success(settingsRestoredMessage("Clientes em Espera"));
      return;
    }
    const guard = captureUnifiedSessionRequestGuard();
    setBusy(true);
    setError("");
    try {
      const saved = await apiRequest<Settings>("/chat/waiting/configuration", {
        method: "PATCH",
        body: JSON.stringify({ expectedRevision: base.revision, configuration: draft }),
      });
      guard();
      setBase(saved);
      setDraft(structuredClone(saved.configuration));
      client.setQueryData(key, saved);
      if (!saved.configuration.enabled)
        client.setQueryData(["trixus", "chat-waiting-popup", user?.empresaId, user?.id], {
          enabled: false,
          items: [],
        });
      void client.invalidateQueries({
        queryKey: ["trixus", "chat-waiting-summary", user?.empresaId, user?.id],
      });
      void client.invalidateQueries({
        queryKey: ["trixus", "chat-waiting-claim", user?.empresaId, user?.id],
      });
      toast.success("Configurações de Clientes em Espera salvas.");
    } catch (e) {
      try {
        guard();
        setError((e as Error).message);
      } catch {
        /* session changed */
      }
    } finally {
      setBusy(false);
    }
  }
  if (query.isPending) return <p role="status">Carregando Clientes em Espera...</p>;
  if (!draft)
    return <p role="alert">Não foi possível carregar a configuração de Clientes em Espera.</p>;
  const number = (value: string) => (value === "" ? null : Number(value));
  return (
    <Card>
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <Clock className="h-4 w-4" />
          Clientes em Espera
        </h2>
        <Switch
          aria-label="Ativar Clientes em Espera"
          checked={draft.enabled}
          disabled={busy}
          onCheckedChange={(enabled) => setDraft({ ...draft, enabled })}
        />
      </div>
      <div
        role="note"
        className="mt-3 flex items-center gap-2 rounded-lg bg-blue-50 px-3 py-2 text-xs text-blue-700 dark:bg-blue-950/30 dark:text-blue-300"
      >
        <Info className="h-4 w-4 shrink-0" />
        <span>
          Monitore o tempo desde a primeira mensagem do cliente ainda sem resposta. Respostas
          públicas do atendente ou do bot encerram a espera.
        </span>
      </div>
      {draft.enabled && (
        <div className="mt-4 space-y-4">
          <label className="block w-1/2 sm:w-full text-sm">
            {"Intervalo dos popups (minutos) "}
            {draft.enabled && <span className="text-destructive">*</span>}
            <input
              type="number"
              min="1"
              required={draft.enabled}
              disabled={busy || !draft.enabled}
              className="mt-1 block h-10 w-full rounded-xl border border-border bg-muted/30 px-3"
              value={draft.popupIntervalMinutes ?? ""}
              onChange={(e) => setDraft({ ...draft, popupIntervalMinutes: number(e.target.value) })}
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            {Object.entries(draft.queues).map(([id, limits]) => (
              <div key={id} className="rounded-xl border border-border p-3">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-2 text-sm font-medium">
                    {React.createElement(
                      (
                        {
                          ativas: Play,
                          standby: PauseCircle,
                          fila: Clock3,
                          leads: UserPlus,
                        } as Record<string, typeof Play>
                      )[id] ?? Clock,
                      { className: "h-4 w-4 text-primary" },
                    )}
                    {queueNames.find((queue) => queue.id === id)?.label ?? id}
                  </span>
                  <Switch
                    aria-label={`Monitorar ${id}`}
                    checked={limits.enabled}
                    disabled={busy || !draft.enabled}
                    onCheckedChange={(enabled) =>
                      setDraft({
                        ...draft,
                        queues: { ...draft.queues, [id]: { ...limits, enabled } },
                      })
                    }
                  />
                </div>
                {
                  <div className="mt-3 grid grid-cols-2 gap-3">
                    {(["agentMinutes", "supervisionMinutes"] as const).map((field) => (
                      <label key={field} className="text-xs">
                        {field === "agentMinutes" ? "Primeiro alerta" : "Alerta à supervisão"}
                        {" (min) "}
                        {draft.enabled && limits.enabled && (
                          <span className="text-destructive">*</span>
                        )}
                        <input
                          type="number"
                          min="1"
                          required={draft.enabled && limits.enabled}
                          disabled={busy || !draft.enabled || !limits.enabled}
                          className="mt-1 h-10 w-full rounded-xl border border-border bg-muted/30 px-3"
                          value={limits[field] ?? ""}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              queues: {
                                ...draft.queues,
                                [id]: { ...limits, [field]: number(e.target.value) },
                              },
                            })
                          }
                        />
                      </label>
                    ))}
                  </div>
                }
              </div>
            ))}
          </div>
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="mt-4 flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
        >
          <TriangleAlert className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}
      <div className="mt-4 flex justify-between gap-2 border-t border-border pt-4">
        <Button variant="secondary" disabled={busy} onClick={() => void save(true)}>
          <RotateCcw className="h-4 w-4" />
          Restaurar padrão
        </Button>
        <Button disabled={!dirty || busy} onClick={() => void save()}>
          <Save className="h-4 w-4" />
          {busy ? "Salvando..." : "Salvar alterações"}
        </Button>
      </div>
    </Card>
  );
}
