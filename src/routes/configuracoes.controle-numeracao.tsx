import { settingsRestoredMessage } from "@/lib/settings-restored-message";
import { protocolFormatUsesYear } from "@/lib/protocol-format-year";
import type { ManualRefreshController } from "@/hooks/use-manual-refresh";
import {
  RefreshButton,
  RefreshLoading,
  RefreshContent,
  useManualRefresh,
} from "@/components/trixus-library";
import { registrationSaveLabel } from "@/lib/registration-button";
import { useTenantEntitlements, tenantModules } from "@/hooks/use-tenant-entitlements";
import * as React from "react";
import { createFileRoute, redirect } from "@tanstack/react-router";
import {
  AlertTriangle,
  MessageCircle,
  MessagesSquare,
  RotateCcw,
  Save,
  Ticket,
} from "lucide-react";
import { toast } from "sonner";
import {
  captureUnifiedSessionRequestGuard,
  usePresentedSession,
} from "@/lib/unified-session-runtime";
import { ConfirmDialog } from "@/components/trixus-library";
import { Button, Card, Field, Input, Select } from "@/components/trixus-library";
import { organizationApi, type ApiProtocolSettings } from "@/lib/trixus-api";

export const Route = createFileRoute("/configuracoes/controle-numeracao")({
  validateSearch: (search) => ({
    module: search.module === "CHAT" || search.module === "TICKET" ? search.module : undefined,
  }),
  beforeLoad: ({ search }) => {
    throw redirect({
      to:
        search.module === "CHAT"
          ? "/configuracoes/controle-numeracao-chat"
          : search.module === "TICKET"
            ? "/configuracoes/controle-numeracao-chamados"
            : "/configuracoes",
      replace: true,
    });
  },
  component: NumberingRoute,
});

function NumberingRoute() {
  const search = Route.useSearch();
  return <ControleNumeracaoPage module={search.module as "CHAT" | "TICKET" | undefined} />;
}

const FORMAT_OPTIONS: Array<{
  value: ApiProtocolSettings["format"];
  label: string;
}> = [
  {
    value: "YEAR_SEQUENCE",
    label: "Ano + Sequencial",
  },
  {
    value: "YEAR_MONTH_SEQUENCE",
    label: "Ano + Mês + Sequencial",
  },
  {
    value: "DATE_SEQUENCE",
    label: "Data + Sequencial",
  },
  {
    value: "SEQUENCE",
    label: "Sequencial Único",
  },
  {
    value: "CUSTOM",
    label: "Personalizado",
  },
];

type PendingConfirmation = {
  current: ApiProtocolSettings;
  remaining: ApiProtocolSettings[];
  restoring?: boolean;
};

export function ControleNumeracaoPage({
  module: selectedModule,
}: { module?: "CHAT" | "TICKET" } = {}) {
  const user = usePresentedSession((state) => state.user);
  const tenantKey = `${user?.empresaId ?? ""}:${user?.id ?? ""}`;
  const entitlements = useTenantEntitlements();
  const modules = tenantModules(
    entitlements.data?.features,
    Boolean(entitlements.data) && !entitlements.isError,
  );
  const moduleEnabled = (module: ApiProtocolSettings["module"]) =>
    module === "CHAT" ? modules.chat : modules.tickets;
  const manualRefresh = useManualRefresh(null);
  const [settings, setSettings] = React.useState<ApiProtocolSettings[]>([]);
  const [original, setOriginal] = React.useState<ApiProtocolSettings[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [advancing, setAdvancing] = React.useState(false);
  const [pending, setPending] = React.useState<PendingConfirmation | null>(null);

  const reload = React.useCallback(async () => {
    setLoading(true);
    setSettings([]);
    setOriginal([]);
    setPending(null);
    const assertCurrent = captureUnifiedSessionRequestGuard();
    try {
      const result = await organizationApi.protocolSettings();
      assertCurrent();
      setSettings(result);
      setOriginal(result);
      return true;
    } catch (error) {
      toast.error((error as Error).message || "Não foi possível carregar os protocolos.");
      return false;
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => void reload(), [reload, tenantKey]);

  const update = (module: ApiProtocolSettings["module"], patch: Partial<ApiProtocolSettings>) => {
    setSettings((current) =>
      current.map((item) => (item.module === module ? { ...item, ...patch } : item)),
    );
  };

  const dirtySettings = settings.filter((item) => {
    if (!moduleEnabled(item.module) || (selectedModule && item.module !== selectedModule))
      return false;
    const previous = original.find((candidate) => candidate.module === item.module);
    return !previous || protocolSignature(previous) !== protocolSignature(item);
  });

  const persist = async (
    items: ApiProtocolSettings[],
    confirmedModule?: ApiProtocolSettings["module"],
    restoring = false,
  ) => {
    if (!items.length) return true;
    setSaving(true);
    try {
      for (let index = 0; index < items.length; index += 1) {
        const item = items[index];
        const result = await organizationApi.updateProtocolSettings({
          module: item.module,
          format: item.format,
          digits: item.digits,
          yearDigits: item.yearDigits ?? 4,
          reset: item.reset,
          customPattern: item.customPattern,
          confirmChange: confirmedModule === item.module,
        });
        if (result.confirmationRequired) {
          setPending({ current: item, remaining: items.slice(index), restoring });
          return false;
        }
        setOriginal((current) => [
          ...current.filter((candidate) => candidate.module !== result.module),
          result,
        ]);
        setSettings((current) =>
          current.map((candidate) => (candidate.module === result.module ? result : candidate)),
        );
      }
      setPending(null);
      toast.success(
        restoring
          ? settingsRestoredMessage(
              selectedModule === "CHAT"
                ? "Numeração do Chat"
                : selectedModule === "TICKET"
                  ? "Numeração de Chamados"
                  : "Numeração de Chat e Chamados",
            )
          : "Controle de numeração atualizado.",
      );
      await reload();
      return true;
    } catch (error) {
      toast.error((error as Error).message || "Não foi possível salvar a numeração.");
      return false;
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <Card padding={false}>
        <div className="flex items-start gap-3 border-b border-border p-3 sm:p-4">
          <div className="rounded-lg bg-primary/10 p-2 text-primary">
            {selectedModule === "CHAT" ? (
              <MessagesSquare className="h-5 w-5" />
            ) : (
              <Save className="h-5 w-5" />
            )}
          </div>
          <div>
            <h2 className="text-base font-semibold">
              {selectedModule === "CHAT"
                ? "Protocolo do Chat"
                : selectedModule === "TICKET"
                  ? "Protocolo de Chamados"
                  : "Controle de Numeração"}
            </h2>
            <p className="text-xs text-muted-foreground">
              {selectedModule
                ? `Defina o padrão dos protocolos do módulo ${selectedModule === "CHAT" ? "Chat" : "Chamados"}`
                : "Defina os padrões dos protocolos de Chat e Chamados."}
            </p>
          </div>
        </div>

        {loading || manualRefresh.refreshing ? (
          <div className="py-12 text-center text-sm text-muted-foreground">
            Carregando configurações...
          </div>
        ) : (
          <div className="space-y-3 p-3 sm:p-4">
            {settings
              .filter(
                (item) =>
                  moduleEnabled(item.module) && (!selectedModule || item.module === selectedModule),
              )
              .map((item) => (
                <React.Fragment key={`${tenantKey}:${item.module}`}>
                  <fieldset disabled={saving || advancing}>
                    <ProtocolModuleCard
                      item={item}
                      onChange={update}
                      showHeading={!selectedModule}
                    />
                  </fieldset>
                  {item.module !== "CHAT" && (
                    <SequenceAdvance
                      refresh={manualRefresh}
                      item={item}
                      disabled={saving || advancing || !!pending || dirtySettings.length > 0}
                      onBusy={setAdvancing}
                      onReload={reload}
                    />
                  )}
                </React.Fragment>
              ))}

            <div className="flex items-start gap-3 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
              <div className="text-xs">
                <p className="font-semibold">Importante</p>
                <p className="text-muted-foreground">
                  A sequência continua ao ultrapassar o limite de dígitos definido.
                </p>
                <p className="text-muted-foreground">
                  As novas configurações valem somente para os próximos protocolos. Os números já
                  gerados não serão alterados.
                </p>
              </div>
            </div>

            <div className="flex justify-between gap-2 border-t border-border pt-4">
              <Button
                variant="secondary"
                disabled={saving || advancing || !!pending}
                onClick={() =>
                  void persist(
                    settings
                      .filter(
                        (item) =>
                          moduleEnabled(item.module) &&
                          (!selectedModule || item.module === selectedModule),
                      )
                      .map((item) => ({
                        ...item,
                        format: item.module === "CHAT" ? "YEAR_SEQUENCE" : "SEQUENCE",
                        digits: 3,
                        yearDigits: 4,
                        reset: item.module === "CHAT" ? "YEARLY" : "NEVER",
                        customPattern: null,
                      })),
                    undefined,
                    true,
                  )
                }
              >
                <RotateCcw className="h-4 w-4" />
                Restaurar padrão
              </Button>
              <Button
                variant="primary"
                className="save-action-button"
                disabled={saving || advancing || dirtySettings.length === 0}
                onClick={() => void persist(dirtySettings)}
              >
                <Save className="mr-1.5 h-4 w-4" />
                {registrationSaveLabel(true)}
              </Button>
            </div>
          </div>
        )}
      </Card>

      <ConfirmDialog
        open={!!pending}
        title="Alterar padrão de protocolo?"
        description="Os protocolos antigos permanecerão inalterados. Somente os novos usarão o novo padrão."
        confirmLabel="Continuar"
        onClose={() => {
          const closingModule = pending?.current.module;
          setPending((current) => (current?.current.module === closingModule ? null : current));
        }}
        onConfirm={async () => {
          if (!pending) return;
          const confirmation = pending;
          setPending(null);
          await persist(
            confirmation.remaining,
            confirmation.current.module,
            confirmation.restoring,
          );
        }}
      />
    </div>
  );
}

function ProtocolModuleCard({
  item,
  onChange,
  showHeading = true,
}: {
  showHeading?: boolean;
  item: ApiProtocolSettings;
  onChange: (module: ApiProtocolSettings["module"], patch: Partial<ApiProtocolSettings>) => void;
}) {
  const usesYear = protocolFormatUsesYear(item.format, item.customPattern);
  const isChat = item.module === "CHAT";
  const Icon = isChat ? MessageCircle : Ticket;
  return (
    <section
      className={
        !showHeading || isChat ? "min-w-0" : "overflow-hidden rounded-xl border border-border"
      }
    >
      {showHeading && (
        <div
          className={`flex items-center gap-3 px-3 py-3 sm:px-4 ${isChat ? "" : "border-b border-border"}`}
          style={{
            backgroundColor: isChat
              ? undefined
              : "color-mix(in srgb, var(--surface-1) 98%, var(--foreground) 2%)",
          }}
        >
          <div className="rounded-lg bg-surface-2 p-2 text-foreground">
            <Icon className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-semibold">
              {"Protocolo "}
              {isChat ? "do Chat" : "de Chamados"}
            </h3>
            <p className="text-xs text-muted-foreground">
              Defina o padrão dos protocolos {isChat ? "das novas conversas" : "dos chamados"}.
            </p>
          </div>
        </div>
      )}

      <div className={!showHeading || isChat ? "min-w-0" : "p-3 sm:p-4"}>
        <fieldset>
          <legend className="text-xs font-semibold">Formato de numeração</legend>
          <div className="mt-2 grid grid-cols-2 gap-2 xl:grid-cols-5">
            {FORMAT_OPTIONS.map((option) => {
              const selected = item.format === option.value;
              return (
                <label
                  key={option.value}
                  className={`cursor-pointer rounded-lg border p-2.5 pr-1 sm:pr-2.5 transition hover:border-primary/60 ${
                    selected ? "border-primary bg-primary/5 ring-1 ring-primary" : "border-border"
                  }`}
                >
                  <span className="flex items-start gap-2">
                    <input
                      type="radio"
                      name={`protocol-format-${item.module}`}
                      value={option.value}
                      checked={selected}
                      onChange={() =>
                        onChange(item.module, {
                          format: option.value,
                          ...(option.value === "CUSTOM"
                            ? { reset: item.reset === "DAILY" ? "NEVER" : item.reset }
                            : { reset: defaultResetForFormat(option.value) }),
                        })
                      }
                      className="mt-0.5 h-4 w-4 accent-primary"
                    />
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold">{option.label}</span>
                      <span className="mt-1 block font-mono text-[10px] text-muted-foreground">
                        Exemplo: {protocolPreview({ ...item, format: option.value })}
                      </span>
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <div
          className={`mt-3 grid grid-cols-2 gap-3 ${
            item.format === "CUSTOM"
              ? usesYear
                ? "md:grid-cols-2 xl:grid-cols-5"
                : "md:grid-cols-2 xl:grid-cols-4"
              : usesYear
                ? "md:grid-cols-2 xl:grid-cols-4"
                : "md:grid-cols-3"
          }`}
        >
          {usesYear && (
            <Field label="Dígitos do ano">
              <Select
                aria-label={`Dígitos do ano ${item.module}`}
                value={item.yearDigits ?? 4}
                disabled={item.format === "SEQUENCE"}
                onChange={(event) =>
                  onChange(item.module, { yearDigits: Number(event.target.value) as 2 | 4 })
                }
              >
                <option value="4">4 dígitos</option>
                <option value="2">2 dígitos</option>
              </Select>
            </Field>
          )}
          <Field label="Qtd. de dígitos do sequencial">
            <Select
              value={String(item.digits)}
              onChange={(event) => onChange(item.module, { digits: Number(event.target.value) })}
            >
              {[2, 3, 4, 5, 6, 7, 8, 9, 10].map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Resetar sequencial">
            <Select
              value={item.format === "DATE_SEQUENCE" ? "DAILY" : item.reset}
              disabled={item.format !== "CUSTOM"}
              onChange={(event) =>
                onChange(item.module, {
                  reset: event.target.value as ApiProtocolSettings["reset"],
                })
              }
            >
              {item.format === "DATE_SEQUENCE" && <option value="DAILY">Diariamente</option>}
              <option value="YEARLY">Anualmente</option>
              <option value="MONTHLY">Mensalmente</option>
              <option value="NEVER">Nunca</option>
            </Select>
          </Field>
          {item.format === "CUSTOM" && (
            <Field label="Padrão personalizado">
              <div>
                <Input
                  value={item.customPattern ?? ""}
                  onChange={(event) => onChange(item.module, { customPattern: event.target.value })}
                  placeholder={isChat ? "CHAT.{YEAR}.{SEQ}" : "CH.{YEAR}.{SEQ}"}
                />
                <p className="mt-1 text-[10px] text-muted-foreground">
                  Variáveis: {"{YEAR}"}
                  {", "}
                  {"{MONTH}"}
                  {", "}
                  {"{DATE}"}
                  {" e "}
                  {"{SEQ}"}.
                </p>
              </div>
            </Field>
          )}
          <Field label="Visualização do próximo protocolo" mobileLabel="Próximo protocolo">
            <Input value={protocolPreview(item)} readOnly className="font-mono" />
          </Field>
        </div>
      </div>
    </section>
  );
}

function protocolSignature(item: ApiProtocolSettings) {
  return JSON.stringify({
    module: item.module,
    format: item.format,
    digits: item.digits,
    yearDigits: item.yearDigits ?? 4,
    reset: item.reset,
    customPattern: item.customPattern ?? null,
  });
}

function defaultResetForFormat(
  format: ApiProtocolSettings["format"],
): ApiProtocolSettings["reset"] {
  if (format === "YEAR_SEQUENCE") return "YEARLY";
  if (format === "YEAR_MONTH_SEQUENCE") return "MONTHLY";
  if (format === "DATE_SEQUENCE") return "DAILY";
  return "NEVER";
}

function protocolPreview(item: ApiProtocolSettings) {
  const now = new Date();
  const year = String(now.getUTCFullYear()).slice(item.yearDigits === 2 ? -2 : 0);
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  const day = String(now.getUTCDate()).padStart(2, "0");
  const lastDigits = item.preview.match(/(\d+)$/)?.[1];
  const seq = String(lastDigits ? Number(lastDigits) : 1).padStart(item.digits, "0");
  if (item.format === "YEAR_SEQUENCE") return `${year}.${seq}`;
  if (item.format === "YEAR_MONTH_SEQUENCE") return `${year}.${month}.${seq}`;
  if (item.format === "DATE_SEQUENCE") return `${year}${month}${day}.${seq}`;
  if (item.format === "CUSTOM") {
    return (
      item.customPattern || (item.module === "CHAT" ? "CHAT.{YEAR}.{SEQ}" : "CH.{YEAR}.{SEQ}")
    )
      .replaceAll("{YEAR}", year)
      .replaceAll("{MONTH}", month)
      .replaceAll("{DATE}", `${year}${month}${day}`)
      .replaceAll("{SEQ}", seq);
  }
  return seq;
}

function SequenceAdvance({
  item,
  disabled,
  onReload,
  onBusy,
  refresh,
}: {
  refresh: ManualRefreshController;
  item: ApiProtocolSettings;
  disabled: boolean;
  onBusy: (busy: boolean) => void;
  onReload: () => Promise<boolean>;
}) {
  const [open, setOpen] = React.useState(false),
    [value, setValue] = React.useState(""),
    [confirm, setConfirm] = React.useState(false),
    [busy, setBusy] = React.useState(false),
    [error, setError] = React.useState("");
  const current = item.nextSequence;
  const target = Number(value);
  const snapshot = typeof current === "number" && !!item.sequencePeriodKey && !!item.sequenceState;
  const valid =
    /^\d+$/.test(value) &&
    Number.isSafeInteger(target) &&
    target <= 2147483647 &&
    target > (current ?? Infinity);
  const advance = async () => {
    if (!valid || !confirm || disabled || busy || !snapshot) return;
    const assertCurrent = captureUnifiedSessionRequestGuard();
    setBusy(true);
    onBusy(true);
    setError("");
    try {
      const result = await organizationApi.updateProtocolSettings({
        module: item.module,
        format: item.format,
        digits: item.digits,
        yearDigits: item.yearDigits ?? 4,
        reset: item.reset,
        customPattern: item.customPattern,
        nextSequence: target,
        confirmSequenceAdvance: true,
        expectedPeriodKey: item.sequencePeriodKey,
        expectedSequenceState: item.sequenceState,
      });
      assertCurrent();
      if (result.confirmationRequired)
        throw Error(result.message || "O avanço não foi confirmado. Atualize os dados.");
      const refreshed = await onReload();
      assertCurrent();
      if (!refreshed)
        throw Error(
          "O resultado não pôde ser atualizado. Consulte os dados antes de tentar novamente.",
        );
      setOpen(false);
      toast.success("Sequência avançada.");
    } catch (cause) {
      try {
        assertCurrent();
        setError(
          (cause as Error).message ||
            "Não foi possível avançar. Atualize os dados antes de tentar novamente.",
        );
      } catch {
        /* Context switched: never display a result in another tenant. */
      }
    } finally {
      setBusy(false);
      onBusy(false);
    }
  };
  return (
    <div className="rounded-xl border border-border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm">
          {"Próximo sequencial: "}
          <strong>{current ?? "Indisponível"}</strong>
        </p>
        <Button
          variant="secondary"
          disabled={disabled || busy || !snapshot || current! >= 2147483647}
          onClick={() => {
            setOpen(!open);
            setValue("");
            setConfirm(false);
            setError("");
          }}
        >
          Avançar sequência
        </Button>
      </div>
      {disabled && (
        <p className="mt-2 text-xs text-muted-foreground">
          Salve as configurações antes de avançar a sequência.
        </p>
      )}
      {!snapshot && (
        <p className="mt-2 text-xs text-muted-foreground">
          {item.sequenceAdvanceUnavailableReason ||
            "Atualize os dados para consultar o estado da sequência."}
        </p>
      )}
      {open && (
        <div className="mt-3 space-y-3 border-t border-border pt-3">
          <p className="text-sm text-warning">
            Esta ação é irreversível: os números pulados não serão utilizados. Protocolos emitidos
            permanecem inalterados.
          </p>
          <Field label="Próximo número sequencial">
            <Input
              aria-label={`Próximo número sequencial ${item.module}`}
              inputMode="numeric"
              value={value}
              disabled={busy}
              onChange={(e) => {
                setValue(e.target.value);
                setConfirm(false);
              }}
            />
          </Field>
          {valid && (
            <p className="text-sm">
              {"Próximo protocolo: "}
              <strong>{protocolPreview({ ...item, preview: String(target) })}</strong>
            </p>
          )}
          {value && !valid && (
            <p role="alert" className="text-sm text-destructive">
              {"Informe um inteiro maior que "}
              {current}
              {" e até 2147483647."}
            </p>
          )}
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={confirm}
              disabled={busy || !valid}
              onChange={(e) => setConfirm(e.target.checked)}
            />
            {"Confirmo o avanço irreversível para o sequencial "}
            {valid ? target : "informado"}.
          </label>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={!valid || !confirm || disabled || busy}
              onClick={() => void advance()}
            >
              {busy ? "Avançando..." : "Confirmar avanço"}
            </Button>
            <RefreshButton
              refresh={refresh}
              disabled={busy}
              label="Atualizar dados"
              onRefresh={onReload}
            />
            <Button variant="secondary" disabled={busy} onClick={() => setOpen(false)}>
              Cancelar
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
