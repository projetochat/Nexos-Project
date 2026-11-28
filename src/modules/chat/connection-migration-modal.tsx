import * as React from "react";
import { Switch } from "@/components/ui/switch";
import {
  CalendarClock,
  UserPlus,
  Workflow,
  History,
  Megaphone,
  MessagesSquare,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import { UserGroupIcon } from "@/components/user-group-icon";
import { Button, Field, Modal, Select, ConfirmDialog } from "@/components/trixus-library";
import { toast } from "sonner";
import {
  connectionsApi,
  type ApiMessagingConnection,
  type ConnectionRemovalProgress,
} from "@/lib/trixus-api";
import { captureUnifiedSessionRequestGuard } from "@/lib/unified-session-runtime";

const summaryFields = [
  { key: "contacts", label: "Contatos", Icon: UserPlus },
  { key: "ongoingConversations", label: "Conversas em andamento", Icon: MessagesSquare },
  { key: "closedConversations", label: "Histórico de conversas", Icon: History },
  { key: "tasks", label: "Agendamentos", Icon: CalendarClock },
  { key: "campaigns", label: "Campanhas", Icon: Megaphone },
  { key: "accessProfiles", label: "Perfis de acesso", Icon: ShieldCheck },
  { key: "groups", label: "Grupos", Icon: UserGroupIcon },
  { key: "botFlows", label: "Fluxos de Bot", Icon: Workflow },
];

export function ConnectionMigrationModal({
  source,
  items,
  canMigrate,
  onClose,
  onMigrated,
}: {
  source: ApiMessagingConnection | null;
  items: ApiMessagingConnection[];
  canMigrate: boolean;
  onClose: () => void;
  onMigrated: () => void;
}) {
  const [migrationEnabled, setMigrationEnabled] = React.useState(false);
  const [destination, setDestination] = React.useState("");
  const [counts, setCounts] = React.useState<Record<string, number> | null>(null);
  const [error, setError] = React.useState("");
  const [confirm, setConfirm] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [operation, setOperation] = React.useState<string | null>(null);
  const [progress, setProgress] = React.useState<ConnectionRemovalProgress | null>(null);
  const [retry, setRetry] = React.useState(0);
  const requestId = React.useRef("");
  const sourceId = source?.id;
  React.useEffect(() => {
    setDestination("");
    setMigrationEnabled(false);
    setCounts(null);
    setError("");
    setConfirm(false);
    setBusy(false);
    setOperation(null);
    setProgress(null);
    requestId.current = crypto.randomUUID();
  }, [sourceId]);
  React.useEffect(() => {
    if (!sourceId) return;
    let active = true;
    const guard = captureUnifiedSessionRequestGuard();
    setError("");
    void connectionsApi
      .pendingRemoval(sourceId)
      .then((pending) => {
        guard();
        if (active && pending) {
          setBusy(true);
          setOperation(pending.id);
        }
      })
      .catch(() => {});
    void connectionsApi
      .removalSummary(sourceId)
      .then((result) => {
        guard();
        if (active) setCounts(result.counts);
      })
      .catch((reason) => {
        try {
          guard();
        } catch {
          if (active) onClose();
          return;
        }
        if (active)
          setError(
            reason instanceof Error ? reason.message : "Não foi possível carregar os registros.",
          );
      });
    return () => {
      active = false;
    };
  }, [sourceId, retry, onClose]);
  React.useEffect(() => {
    if (!operation) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const guard = captureUnifiedSessionRequestGuard();
    const poll = async () => {
      try {
        const result = await connectionsApi.removalProgress(operation);
        guard();
        if (!active) return;
        setProgress(result);
        setError("");
        if (result.status === "completed") {
          setBusy(false);
          setOperation(null);
          onMigrated();
          toast.success("Instância removida.");
          return;
        }
        if (result.status === "failed") {
          setBusy(false);
          setOperation(null);
          requestId.current = crypto.randomUUID();
          setError(result.error || "A operação não foi concluída.");
          return;
        }
      } catch {
        try {
          guard();
        } catch {
          active = false;
          setBusy(false);
          setOperation(null);
          onClose();
          return;
        }
        if (!active) return;
        setError("Aguardando reconexão para conferir o andamento. A operação não será reenviada.");
      }
      if (active) timer = setTimeout(poll, 1500);
    };
    void poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [operation, onMigrated, onClose]);
  const close = () => {
    if (!busy) onClose();
  };
  const execute = async () => {
    if (!source || busy || !counts || (migrationEnabled && (!canMigrate || !destination))) return;
    setConfirm(false);
    setBusy(true);
    setError("");
    setProgress({ status: "running", percent: 0, phase: "Preparando operação", error: null });
    const guard = captureUnifiedSessionRequestGuard();
    try {
      const result = await connectionsApi.startRemoval(
        source.id,
        requestId.current,
        migrationEnabled && canMigrate ? destination : undefined,
      );
      guard();
      setOperation(result.id);
    } catch (reason) {
      try {
        guard();
      } catch {
        setBusy(false);
        onClose();
        return;
      }
      setBusy(false);
      setError(reason instanceof Error ? reason.message : "Não foi possível iniciar a operação.");
    }
  };
  return (
    <>
      <Modal
        open={!!source}
        title={busy ? "Removendo instância" : "Excluir instância"}
        onClose={close}
        dismissible={!busy}
        closeOnBackdrop={!busy}
        size="lg"
        footer={
          busy ? undefined : (
            <>
              <Button size="sm" variant="secondary" onClick={close}>
                Cancelar
              </Button>
              <Button
                size="sm"
                variant="destructive"
                disabled={!counts || (migrationEnabled && (!canMigrate || !destination))}
                onClick={() => setConfirm(true)}
              >
                Excluir instância
              </Button>
            </>
          )
        }
      >
        {busy ? (
          <div className="space-y-4" aria-live="polite">
            <p>{progress?.phase ?? "Preparando operação"}</p>
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress?.percent ?? 0}
              aria-label="Progresso da remoção"
              className="h-3 overflow-hidden rounded-full bg-surface-2"
            >
              <div
                className="h-full bg-primary transition-[width]"
                style={{ width: `${progress?.percent ?? 0}%` }}
              />
            </div>
            <p className="text-center font-medium">{progress?.percent ?? 0} de 100%</p>
            <p className="text-sm text-muted-foreground">Aguarde a conclusão da operação.</p>
          </div>
        ) : (
          <div className="space-y-4">
            <p>
              Instância: <strong>"{source?.name}"</strong>
            </p>
            <h3 className="font-semibold">Histórico de Registros</h3>
            {counts ? (
              <div className="grid grid-cols-2 gap-2">
                {summaryFields.map(({ key, label, Icon }) => (
                  <div
                    key={key}
                    className="flex items-center gap-3 rounded-xl border border-border p-3"
                  >
                    <Icon className="h-[18px] w-[18px] shrink-0 text-muted-foreground" />
                    <div className="min-w-0">
                      <div className="text-xs text-muted-foreground">{label}</div>
                      <div>{counts[key] ?? 0}</div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              !error && <p>Carregando registros...</p>
            )}
            {canMigrate && (
              <div className="space-y-3 rounded-xl border border-border p-3">
                <div className="flex items-center justify-between gap-3">
                  <label htmlFor="migrate-instance-records" className="text-sm font-medium">
                    Migrar registros para outra instância
                  </label>
                  <Switch
                    id="migrate-instance-records"
                    checked={migrationEnabled}
                    onCheckedChange={(checked) => {
                      setMigrationEnabled(checked);
                      setDestination("");
                    }}
                  />
                </div>
                {migrationEnabled && (
                  <Field label="Instância de destino *">
                    <Select
                      aria-label="Instância de destino"
                      required
                      value={destination}
                      onChange={(event) => setDestination(event.target.value)}
                    >
                      <option value="">Selecione a instância</option>
                      {items
                        .filter(
                          (item) =>
                            item.id !== sourceId &&
                            item.providerType === source?.providerType &&
                            item.status !== "removed",
                        )
                        .map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.name}
                          </option>
                        ))}
                    </Select>
                  </Field>
                )}
              </div>
            )}
          </div>
        )}
        {error && (
          <div
            role="alert"
            className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"
          >
            {error}
            {!busy && !counts && (
              <Button size="sm" variant="secondary" onClick={() => setRetry((value) => value + 1)}>
                Tentar novamente
              </Button>
            )}
          </div>
        )}
      </Modal>
      <ConfirmDialog
        open={confirm}
        title="Confirmar exclusão da instância"
        onClose={() => setConfirm(false)}
        onConfirm={execute}
        confirmLabel="Confirmar"
        destructive
        description={
          <div className="space-y-3">
            <TriangleAlert className="h-6 w-6 text-red-600" />
            <p>
              A exclusão da instância <strong>"{source?.name}"</strong> é irreversível.
            </p>
            <p>
              {migrationEnabled && destination
                ? "Os registros e vínculos serão migrados para o destino. Depois da conferência, a origem será desconectada e excluída por último."
                : "As conversas, mensagens e demais registros vinculados serão excluídos permanentemente, sem migração."}
            </p>
            <p>Deseja continuar?</p>
          </div>
        }
      />
    </>
  );
}
