import { toast } from "sonner";
import { settingsRestoredMessage } from "@/lib/settings-restored-message";
import { ConfirmationWarning } from "./trixus-library/confirmation-warning";
import * as React from "react";
import { RotateCcw } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "./ui-kit";
import { Modal } from "./modal";
import {
  applyGeneralSettingsRestore,
  GENERAL_RESTORE_EXCLUSIONS,
  GeneralRestoreFailure,
  preflightGeneralSettingsRestore,
  type GeneralRestorePlan,
  type GeneralRestoreResult,
  type RestoreIdentity,
  type RestoreModules,
  type RestoreScope,
} from "@/lib/general-settings-restore";

const scopeNames = {
  general: "Geral",
  chat: "Chat",
  tickets: "Chamados",
  telemetry: "Telemetria",
  subscriptions: "Assinaturas",
};
type Props = {
  scope?: RestoreScope;
  user: RestoreIdentity;
  modules: RestoreModules;
  disabled?: boolean;
  onRestored?: () => void | Promise<unknown>;
};
/** The launcher reads first; only an acknowledged modal confirmation can execute its plan. */
export function GeneralSettingsRestore({
  user,
  modules,
  disabled = false,
  onRestored,
  scope,
}: Props) {
  const client = useQueryClient();
  const [open, setOpen] = React.useState(false);
  const [plan, setPlan] = React.useState<GeneralRestorePlan | null>(null);
  const [busy, setBusy] = React.useState<"preflight" | "apply" | null>(null);
  const [acknowledged, setAcknowledged] = React.useState(false);
  const [error, setError] = React.useState("");
  const [result, setResult] = React.useState<GeneralRestoreResult | null>(null);
  const request = React.useRef(0);
  const contextKey = JSON.stringify([
    user.id,
    user.empresaId,
    user.roleKey,
    user.permissions,
    modules,
    scope,
  ]);
  React.useEffect(() => {
    const token = request;
    token.current++;
    setOpen(false);
    setPlan(null);
    setAcknowledged(false);
    setError("");
    setResult(null);
    setBusy(null);
    return () => {
      token.current++;
    };
  }, [contextKey]);
  async function prepare() {
    if (busy) return;
    const current = ++request.current;
    setOpen(true);
    setPlan(null);
    setBusy("preflight");
    setError("");
    setResult(null);
    try {
      const next = await (scope
        ? preflightGeneralSettingsRestore(user, modules, undefined, scope)
        : preflightGeneralSettingsRestore(user, modules));
      if (current !== request.current) return;
      setPlan(next);
      setAcknowledged(false);
    } catch (cause) {
      if (current === request.current)
        setError(
          cause instanceof Error
            ? cause.message
            : "Não foi possível conferir as configurações. Nada foi alterado.",
        );
    } finally {
      if (current === request.current) setBusy(null);
    }
  }
  async function apply() {
    if (!plan || !acknowledged || busy) return;
    const current = request.current;
    setBusy("apply");
    setError("");
    try {
      const next = await applyGeneralSettingsRestore(plan, { confirmed: true, acknowledged });
      if (current !== request.current) return;
      if (!next.pending.length && !next.uncertain) {
        setOpen(false);
        toast.success(settingsRestoredMessage(scope ? scopeNames[scope] : "Configurações Gerais"));
        if (onRestored) await onRestored();
        else await client.invalidateQueries();
        if (current === request.current && (!scope || scope === "chat"))
          window.dispatchEvent(
            new CustomEvent("trixus:chat-settings-restored", {
              detail: { tenantId: user.empresaId, userId: user.id },
            }),
          );
      } else setResult(next);
    } catch (cause) {
      if (current !== request.current) return;
      if (cause instanceof GeneralRestoreFailure) {
        setResult(cause.result);
        setError(cause.message);
      } else setError(cause instanceof Error ? cause.message : "Não foi possível restaurar.");
    } finally {
      if (current === request.current) {
        setBusy(null);
        setAcknowledged(false);
        void client.invalidateQueries();
      }
    }
  }
  const restoreTitle = scope
    ? `Restaurar Configuração de ${scopeNames[scope]}`
    : "Restaurar Configuração Geral";
  const label = (id: string) => plan?.steps.find((step) => step.id === id)?.label ?? id;
  const finished = Boolean(result);
  return (
    <div className="min-w-0">
      <Button
        data-general-restore-launcher
        type="button"
        variant="secondary"
        size="sm"
        disabled={disabled || Boolean(busy)}
        onClick={() => void prepare()}
      >
        <RotateCcw className={`h-3.5 w-3.5 ${busy === "preflight" ? "animate-spin" : ""}`} />
        {busy === "preflight" ? "Conferindo configurações..." : restoreTitle}
      </Button>
      {error && !open && (
        <p role="alert" className="mt-2 max-w-md text-xs text-destructive">
          {error}
        </p>
      )}
      <Modal
        open={open}
        title={restoreTitle}
        size="lg"
        dismissible={busy !== "apply"}
        onClose={() => {
          if (busy !== "apply") {
            setOpen(false);
            request.current++;
            setBusy(null);
            setPlan(null);
            setError("");
            setResult(null);
          }
        }}
        footer={
          <>
            <Button
              variant="secondary"
              disabled={busy === "apply"}
              onClick={() => {
                setOpen(false);
                request.current++;
                setBusy(null);
                setPlan(null);
                setError("");
                setResult(null);
              }}
            >
              {finished ? "Fechar" : "Cancelar"}
            </Button>
            {!finished && (
              <Button
                variant="destructive"
                disabled={!plan?.steps.length || !acknowledged || Boolean(busy)}
                onClick={() => void apply()}
              >
                {busy === "apply" ? "Restaurando..." : "Confirmar restauração"}
              </Button>
            )}
          </>
        }
      >
        <div className="space-y-3">
          <ConfirmationWarning framed>
            <p className="text-left">
              {scope
                ? `Somente as configurações de ${scopeNames[scope]} listadas abaixo serão restauradas aos padrões de fábrica.`
                : "As configurações desta empresa serão restauradas aos padrões de fábrica."}
              {
                " Outras empresas e parâmetros globais da plataforma não serão alterados. Dados, cadastros, históricos, números já emitidos, sequência, permissões, módulos e credenciais serão preservados."
              }
            </p>
          </ConfirmationWarning>
          <p className="text-sm text-muted-foreground">
            A execução ocorre por etapas. Se uma falhar, as anteriores podem já ter sido salvas; as
            próximas não serão executadas. Não há retorno automático nem nova tentativa automática.
          </p>
          {busy === "preflight" && (
            <p role="status" className="sr-only">
              Conferindo as configurações e permissões. Nenhuma alteração foi executada.
            </p>
          )}
          {Boolean(plan?.steps.length) && (
            <ul className="max-h-60 space-y-2 overflow-y-auto">
              {plan?.steps.map((step) => (
                <li key={step.id} className="rounded-lg border border-border p-3">
                  <p className="text-sm font-medium">{step.label}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{step.consequence}</p>
                </li>
              ))}
            </ul>
          )}
          {scope && <p className="text-sm text-muted-foreground">O dashboard será preservado.</p>}
          {plan && !plan.steps.length && (
            <p role="status" className="text-sm text-muted-foreground">
              Não há parâmetros restauráveis nesta seção.
            </p>
          )}
          <details className="text-sm text-muted-foreground">
            <summary className="cursor-pointer">O que será preservado</summary>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              {GENERAL_RESTORE_EXCLUSIONS.map((text) => (
                <li key={text}>{text}</li>
              ))}
            </ul>
          </details>
          {!finished && (
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-1 h-4 w-4 shrink-0"
                checked={acknowledged}
                disabled={Boolean(busy)}
                onChange={(event) => setAcknowledged(event.target.checked)}
              />
              <span>Li as consequências e autorizo restaurar as configurações desta empresa.</span>
            </label>
          )}
          {error && !plan && (
            <span role="status" className="sr-only">
              {error}
            </span>
          )}
          {error && result && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          {result && (
            <div role="status" className="space-y-3 text-sm">
              <p className="font-medium">
                {result.pending.length || result.uncertain
                  ? "Restauração interrompida"
                  : "Configurações restauradas"}
              </p>
              {!!result.completed.length && (
                <div>
                  <p className="font-medium">Concluídas</p>
                  <ul className="list-disc pl-5">
                    {result.completed.map((id) => (
                      <li key={id}>{label(id)}</li>
                    ))}
                  </ul>
                </div>
              )}
              {result.uncertain && (
                <p className="text-warning">
                  {"Resultado não confirmado: "}
                  {label(result.uncertain)}. Confira essa configuração antes de iniciar outra
                  restauração.
                </p>
              )}
              {!!result.pending.length && (
                <div>
                  <p className="font-medium">Não executadas</p>
                  <ul className="list-disc pl-5">
                    {result.pending.map((id) => (
                      <li key={id}>{label(id)}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}
