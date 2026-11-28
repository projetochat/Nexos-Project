import { toast } from "sonner";
import * as React from "react";
import { Database, Trash2, TriangleAlert } from "lucide-react";
import { Button, Field, Modal, ConfirmDialog, NumberInput } from "@/components/trixus-library";
import { Switch } from "@/components/ui/switch";
import { historyRetentionApi, type HistoryRetentionConfiguration } from "@/lib/trixus-api";
import { captureUnifiedSessionRequestGuard } from "@/lib/unified-session-runtime";
export function HistoryRetentionModal({
  open,
  onClose,
  onCleaned,
}: {
  open: boolean;
  onClose: () => void;
  onCleaned: () => void;
}) {
  const [configuration, setConfiguration] = React.useState<HistoryRetentionConfiguration | null>(
    null,
  );
  const [days, setDays] = React.useState(30);
  const [preview, setPreview] = React.useState<{ count: number; cutoff: string } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [message, setMessage] = React.useState("");
  React.useEffect(() => {
    if (!open) return;
    let active = true;
    const guard = captureUnifiedSessionRequestGuard();
    setConfiguration(null);
    setMessage("");
    setError("");
    void historyRetentionApi
      .get()
      .then((result) => {
        guard();
        if (active) setConfiguration(result);
      })
      .catch(() => {
        if (active) setError("Não foi possível carregar a configuração.");
      });
    return () => {
      active = false;
    };
  }, [open]);
  const clean = async () => {
    if (!preview || busy) return;
    const guard = captureUnifiedSessionRequestGuard();
    const selected = preview;
    setPreview(null);
    setBusy(true);
    setError("");
    let deleted = 0,
      preserved = 0,
      cursor: string | undefined;
    try {
      for (let batch = 0; batch < 1000; batch++) {
        const result = await historyRetentionApi.clean(days, selected.cutoff, cursor);
        guard();
        deleted += result.deleted;
        preserved += result.preserved;
        setMessage(
          `Excluídas ${deleted} de ${selected.count} conversas. Preservadas: ${preserved}.`,
        );
        if (!result.hasMore) break;
        if (!result.cursor || result.cursor === cursor || batch === 999)
          throw new Error(
            "A limpeza atingiu o limite desta execução. Confira os registros restantes.",
          );
        cursor = result.cursor;
      }
      onCleaned();
      onClose();
      toast.success("Limpeza de conversas concluída", {
        description: `Excluídas: ${deleted}. Preservadas: ${preserved}.`,
        position: "top-right",
      });
    } catch (reason) {
      try {
        guard();
        setError(reason instanceof Error ? reason.message : "Não foi possível concluir a limpeza.");
      } catch {
        onClose();
      }
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Modal
        open={open}
        title="Configuração da Conversa"
        onClose={() => {
          if (!busy) onClose();
        }}
        dismissible={!busy}
        closeOnBackdrop={!busy}
        size="lg"
        footer={
          <>
            <Button size="sm" variant="secondary" disabled={busy} onClick={onClose}>
              Cancelar
            </Button>
            <Button
              size="sm"
              disabled={busy || !configuration}
              onClick={async () => {
                if (!configuration) return;
                setBusy(true);
                const guard = captureUnifiedSessionRequestGuard();
                try {
                  const saved = await historyRetentionApi.save(configuration);
                  guard();
                  setConfiguration(saved);
                  setMessage("Configuração salva.");
                } catch (reason) {
                  try {
                    guard();
                    setError(reason instanceof Error ? reason.message : "Não foi possível salvar.");
                  } catch {
                    onClose();
                  }
                } finally {
                  setBusy(false);
                }
              }}
            >
              Salvar configuração
            </Button>
          </>
        }
      >
        <div className="space-y-5">
          <section className="space-y-3 rounded-xl border border-border p-4">
            <div className="flex items-center gap-2">
              <Database className="h-5 w-5 text-primary" />
              <h3 className="flex-1 !text-base font-semibold">Limpeza automática de conversas</h3>
              <Switch
                checked={configuration?.enabled ?? false}
                disabled={busy || !configuration}
                onCheckedChange={(enabled) =>
                  setConfiguration((current) => (current ? { ...current, enabled } : current))
                }
                aria-label="Ativar limpeza automática de conversas"
              />
            </div>
            {configuration?.enabled && (
              <>
                <p className="text-sm text-muted-foreground">
                  Defina por quantos dias as conversas encerradas serão mantidas. O prazo começa no
                  encerramento.
                </p>
                <Field label="Dias para exclusão">
                  <NumberInput
                    min={1}
                    max={36500}
                    step={1}
                    disabled={busy || !configuration?.enabled}
                    value={configuration?.days ?? 30}
                    onChange={(event) =>
                      setConfiguration((current) =>
                        current ? { ...current, days: Number(event.target.value) } : current,
                      )
                    }
                  />
                </Field>
              </>
            )}
          </section>
          <section className="space-y-3 rounded-xl border border-border p-4">
            <h3 className="flex items-center gap-2 !text-base font-semibold">
              <Trash2 className="h-5 w-5 text-destructive" />
              Limpeza manual de conversas
            </h3>
            <p className="text-sm text-muted-foreground">
              Limpeza manual das conversas encerradas. Funciona independentemente da regra
              automática.
            </p>
            <Field label="Limpar conversas com mais de (dias)">
              <div className="flex items-stretch gap-3">
                <NumberInput
                  className="min-w-0 flex-1"
                  min={1}
                  max={36500}
                  step={1}
                  value={days}
                  disabled={busy}
                  onChange={(event) => setDays(Number(event.target.value))}
                />
                <Button
                  className="!h-auto shrink-0 self-stretch"
                  variant="destructive"
                  size="sm"
                  disabled={busy || !Number.isInteger(days) || days < 1 || days > 36500}
                  onClick={async () => {
                    setBusy(true);
                    setError("");
                    const guard = captureUnifiedSessionRequestGuard();
                    try {
                      const result = await historyRetentionApi.preview(days);
                      guard();
                      setPreview(result);
                    } catch (reason) {
                      try {
                        guard();
                        setError(
                          reason instanceof Error
                            ? reason.message
                            : "Não foi possível conferir os registros.",
                        );
                      } catch {
                        onClose();
                      }
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Executar limpeza
                </Button>
              </div>
            </Field>
            <p className="flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
              <TriangleAlert className="h-4 w-4 shrink-0" />
              Os registros serão excluídos permanentemente. Esta ação não poderá ser desfeita.
            </p>
          </section>
          {busy && (
            <div role="status" className="animate-pulse rounded-lg bg-surface-2 p-3">
              Processando… {message}
            </div>
          )}
          {!busy && message && (
            <p role="status" className="text-sm">
              {message}
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>
      </Modal>
      <ConfirmDialog
        open={!!preview}
        title="Executar limpeza de conversas?"
        destructive
        confirmLabel="Executar limpeza"
        onClose={() => setPreview(null)}
        onConfirm={clean}
        description={
          <p>
            Excluir permanentemente <strong>{preview?.count ?? 0}</strong> conversas encerradas há
            mais de <strong>{days} dias</strong>? Esta operação não poderá ser desfeita.
          </p>
        }
      />
    </>
  );
}
