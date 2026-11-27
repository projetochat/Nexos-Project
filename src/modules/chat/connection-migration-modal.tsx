import * as React from "react";
import {
  CalendarClock,
  UserPlus,
  TriangleAlert,
  Workflow,
  History,
  Megaphone,
  MessagesSquare,
  ShieldCheck,
} from "lucide-react";
import { UserGroupIcon } from "@/components/user-group-icon";
import { toast } from "sonner";
import { Button, Field, Modal, Select, ConfirmDialog } from "@/components/trixus-library";
import { Switch } from "@/components/ui/switch";
import {
  connectionsApi,
  type ApiMessagingConnection,
  type ConnectionMigrationPreview,
} from "@/lib/trixus-api";
import { captureUnifiedSessionRequestGuard } from "@/lib/unified-session-runtime";

const pendingSourceDeletions = new Set<string>();

export function ConnectionMigrationModal({
  source,
  items,
  canDeleteSource,
  onClose,
  onMigrated,
}: {
  source: ApiMessagingConnection | null;
  items: ApiMessagingConnection[];
  canDeleteSource: boolean;
  onClose: () => void;
  onMigrated: () => void;
}) {
  const [destination, setDestination] = React.useState("");
  const [preview, setPreview] = React.useState<ConnectionMigrationPreview | null>(null);
  const [deleteSource, setDeleteSource] = React.useState(false);
  const [confirmDeletion, setConfirmDeletion] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [previewLoading, setPreviewLoading] = React.useState(false);
  const [retry, setRetry] = React.useState(0);
  const [error, setError] = React.useState("");
  const request = React.useRef(0);
  const sourceId = source?.id;
  const sourceProvider = source?.providerType;
  const destinations = React.useMemo(
    () =>
      items.filter(
        (item) =>
          item.id !== sourceId && item.providerType === sourceProvider && item.status !== "removed",
      ),
    [items, sourceId, sourceProvider],
  );
  React.useEffect(() => {
    request.current++;
    setDestination(destinations.length === 1 ? destinations[0].id : "");
    setPreview(null);
    setConfirmDeletion(false);
    setDeleteSource(false);
    setError("");
    setBusy(false);
  }, [sourceId, destinations]);
  React.useEffect(() => {
    const current = ++request.current;
    setPreview(null);
    if (!sourceId || !destination) {
      setPreviewLoading(false);
      return;
    }
    let cancelled = false;
    const guard = captureUnifiedSessionRequestGuard();
    setPreviewLoading(true);
    setError("");
    void connectionsApi
      .previewMigration(sourceId, destination)
      .then((result) => {
        guard();
        if (!cancelled && current === request.current) setPreview(result);
      })
      .catch((error) => {
        if (!cancelled && current === request.current)
          setError(error instanceof Error ? error.message : "Não foi possível carregar o resumo.");
      })
      .finally(() => {
        if (!cancelled && current === request.current) setPreviewLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [sourceId, destination, retry]);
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
  const close = () => {
    if (!busy) {
      request.current++;
      onClose();
    }
  };
  const migrate = async () => {
    if (
      !source ||
      !destination ||
      !preview ||
      previewLoading ||
      busy ||
      preview.blockedReasons.length ||
      pendingSourceDeletions.has(source.id)
    )
      return;
    const current = ++request.current;
    const guard = captureUnifiedSessionRequestGuard();
    const removeOrigin = canDeleteSource && deleteSource;
    setBusy(true);
    setError("");
    const sourceId = source.id;
    if (removeOrigin) {
      pendingSourceDeletions.add(sourceId);
      setConfirmDeletion(false);
      onClose();
      toast.info("Migração e exclusão em andamento. Você pode continuar usando o sistema.");
    }
    try {
      const result = await connectionsApi.migrate(source.id, preview.token, {
        deleteSource: removeOrigin,
      });
      guard();
      if (!removeOrigin && current !== request.current) return;
      if (result.sourceDeleted === true)
        toast.success(
          "Histórico migrado e instância de origem excluída. Nenhuma mensagem foi reenviada.",
        );
      else if (removeOrigin)
        toast.error(
          `Histórico migrado. A origem permaneceu: ${result.sourceDeletionError ?? "a exclusão não foi confirmada."}`,
        );
      else toast.success("Histórico e vínculos migrados. Nenhuma mensagem foi reenviada.");
      if (result.unavailableHistoricalMediaCount)
        toast.warning(
          `Migração concluída. ${result.unavailableHistoricalMediaCount} arquivo(s) antigo(s) já estavam indisponíveis no provedor. Os registros foram preservados.`,
          { duration: 12000 },
        );
      onMigrated();
    } catch (error) {
      try {
        guard();
      } catch {
        return;
      }
      if (removeOrigin)
        toast.error(
          error instanceof Error
            ? error.message
            : "Não foi possível confirmar a conclusão da migração. Atualize a lista para conferir o resultado.",
        );
      else if (current === request.current) {
        setError(error instanceof Error ? error.message : "Não foi possível migrar.");
        setPreview(null);
      }
    } finally {
      pendingSourceDeletions.delete(sourceId);
      if (current === request.current) setBusy(false);
    }
  };
  return (
    <>
      <Modal
        open={!!source}
        onClose={close}
        title="Migrar histórico e vínculos"
        size="lg"
        footer={
          <>
            <Button variant="secondary" disabled={busy} onClick={close}>
              Cancelar
            </Button>
            <Button
              size="sm"
              variant={canDeleteSource && deleteSource ? "destructive" : "primary"}
              disabled={busy || previewLoading || !preview || preview.blockedReasons.length > 0}
              onClick={() => {
                if (canDeleteSource && deleteSource) setConfirmDeletion(true);
                else void migrate();
              }}
            >
              {busy
                ? deleteSource
                  ? "Migrando e excluindo..."
                  : "Migrando..."
                : canDeleteSource && deleteSource
                  ? "Migrar e excluir origem"
                  : "Migrar"}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-sm">
            Origem: <strong>{source?.name}</strong>
          </p>
          <Field label="Instância de destino *">
            <Select
              value={destination}
              disabled={busy}
              onChange={(event) => {
                request.current++;
                setDestination(event.target.value);
                setPreview(null);
                setError("");
              }}
            >
              <option value="">Selecione</option>
              {destinations.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </Select>
          </Field>
          <h3 className="text-sm font-semibold">Histórico de Registros</h3>
          {previewLoading && (
            <p role="status" className="text-sm text-muted-foreground">
              Carregando resumo de registros...
            </p>
          )}
          {!destination && (
            <p className="text-sm text-muted-foreground">
              Selecione a instância de destino para exibir os registros.
            </p>
          )}
          {preview && (
            <>
              <dl className="grid grid-cols-2 gap-2 text-sm" aria-label="Resumo de registros">
                {summaryFields.map(({ key, label, Icon }) => {
                  const count = preview.counts[key] ?? 0;
                  return (
                    <div
                      key={key}
                      className="rounded-lg border border-border p-2"
                      style={{
                        display: "grid",
                        gridTemplateColumns: "18px minmax(0, 1fr)",
                        columnGap: "8px",
                      }}
                    >
                      <Icon
                        className="text-muted-foreground"
                        style={{
                          width: "18px",
                          height: "18px",
                          gridRow: "1 / 3",
                          alignSelf: "center",
                        }}
                        aria-hidden="true"
                      />
                      <dt className="text-xs text-muted-foreground">{label}</dt>
                      <dd style={{ margin: 0 }}>{count}</dd>
                    </div>
                  );
                })}
              </dl>
              {preview.blockedReasons.length > 0 && (
                <div
                  role="alert"
                  className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
                >
                  <ul className="list-disc pl-4">
                    {preview.blockedReasons.map((reason) => (
                      <li key={reason}>{reason}</li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
          {error && (
            <div
              role="alert"
              className="space-y-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
            >
              <p>{error}</p>
              {!preview && !busy && destination && (
                <Button
                  variant="secondary"
                  disabled={previewLoading}
                  onClick={() => setRetry((value) => value + 1)}
                >
                  Tentar novamente
                </Button>
              )}
            </div>
          )}
          {canDeleteSource && (
            <div
              className="rounded-xl border border-red-200 bg-red-50 p-3 dark:border-red-900 dark:bg-red-950/30"
              data-migration-delete-origin
            >
              <label className="flex items-center justify-between gap-4 text-sm font-medium">
                <span className="flex items-center gap-2">
                  <TriangleAlert className="h-4 w-4 shrink-0 text-red-500" aria-hidden="true" />
                  Excluir instância de origem após migração
                </span>
                <Switch
                  checked={deleteSource}
                  disabled={busy}
                  aria-label="Excluir instância de origem após migração"
                  onCheckedChange={setDeleteSource}
                />
              </label>
            </div>
          )}
        </div>
      </Modal>
      <ConfirmDialog
        open={confirmDeletion && !!source}
        title="Confirmar migração e exclusão"
        destructive
        description={
          <>
            <strong>A exclusão da instância de origem é irreversível.</strong>
            <p className="mt-2">
              O histórico e os vínculos serão migrados para a instância de destino. Depois da
              migração, a instância <strong>"{source?.name}"</strong> será excluída. Se houver falha
              na remoção, a origem será mantida para proteger os dados.
            </p>
            <p className="mt-2">Deseja continuar?</p>
          </>
        }
        confirmLabel="Confirmar"
        cancelLabel="Cancelar"
        pendingLabel="Migrando e excluindo..."
        onClose={() => setConfirmDeletion(false)}
        onConfirm={migrate}
      />
    </>
  );
}
