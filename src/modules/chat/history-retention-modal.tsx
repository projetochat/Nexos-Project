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
  const [selection, setSelection] = React.useState({ media: true, texts: false });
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
        const result = await historyRetentionApi.clean(days, selected.cutoff, cursor, selection);
        guard();
        deleted += result.deleted;
        preserved += result.preserved;
        setMessage(
          `Conteúdo limpo em ${deleted} de ${selected.count} conversas. Preservadas: ${preserved}.`,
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
        description: `Conteúdo limpo em ${deleted} conversas. Conversas preservadas.`,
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
              disabled={busy || !configuration || (!configuration.media && !configuration.texts)}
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
                  Defina após quantos dias o conteúdo selecionado será limpo. O prazo começa no
                  encerramento. Conversas, protocolos e registros de atendimento serão preservados.
                </p>
                <ContentSelection
                  value={{
                    media: configuration?.media ?? true,
                    texts: configuration?.texts ?? false,
                  }}
                  disabled={busy}
                  onChange={(value) =>
                    setConfiguration((current) => (current ? { ...current, ...value } : current))
                  }
                />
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
            <ContentSelection value={selection} disabled={busy} onChange={setSelection} />
            <Field label="Limpar conteúdo com mais de (dias)">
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
                  disabled={
                    busy ||
                    (!selection.media && !selection.texts) ||
                    !Number.isInteger(days) ||
                    days < 1 ||
                    days > 36500
                  }
                  onClick={async () => {
                    setBusy(true);
                    setError("");
                    const guard = captureUnifiedSessionRequestGuard();
                    try {
                      const result = await historyRetentionApi.preview(days, selection);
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
              Somente o conteúdo selecionado será excluído permanentemente. Conversas, protocolos e
              registros de atendimento serão preservados.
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
            Excluir permanentemente{" "}
            <strong>
              {[selection.media && "mídias", selection.texts && "textos"]
                .filter(Boolean)
                .join(" e ")}
            </strong>{" "}
            de <strong>{preview?.count ?? 0}</strong> conversas encerradas há mais de{" "}
            <strong>{days} dias</strong>? Conversas, protocolos e registros de atendimento serão
            preservados. Esta operação não poderá ser desfeita.
          </p>
        }
      />
    </>
  );
}

function ContentSelection({
  value,
  disabled,
  onChange,
}: {
  value: { media: boolean; texts: boolean };
  disabled: boolean;
  onChange: (value: { media: boolean; texts: boolean }) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-3">
      {(
        [
          ["media", "Mídias"],
          ["texts", "Textos"],
        ] as const
      ).map(([key, label]) => (
        <label
          key={key}
          className="flex items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm"
        >
          <span>{label}</span>
          <Switch
            aria-label={`Limpar ${label.toLowerCase()}`}
            checked={value[key]}
            disabled={disabled}
            onCheckedChange={(checked) => onChange({ ...value, [key]: checked })}
          />
        </label>
      ))}
    </div>
  );
}
