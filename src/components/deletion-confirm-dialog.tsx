"use client";
import { emphasizeQuotedNames } from "@/lib/quoted-name";
import { deletionDependencyIcon } from "./trixus-library/deletion-dependency-icon";
import { ConfirmationWarning } from "./trixus-library/confirmation-warning";
import { completeManualRefreshFeedback } from "@/hooks/use-manual-refresh";
import { RefreshLoading } from "@/components/refresh-button";

import * as React from "react";
import { AlertCircle, LoaderCircle, RefreshCw, X } from "lucide-react";

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button, closeButtonClassName } from "@/components/ui-kit";
import { cn } from "@/lib/utils";

export type DeletionDependencyOperation = "unlink" | "reassign" | "delete";

export type DeletionImpactItem = {
  id: string;
  label: string;
  description?: string;
};

export type DeletionDependency = {
  id: string;
  label: string;
  count: number;
  operation: DeletionDependencyOperation;
  /** Text supplied by the domain, for example "Serão reassociados ao atendimento geral". */
  operationLabel: string;
  items?: DeletionImpactItem[];
  hasMore?: boolean;
};

export type DeletionConsequence = {
  id: string;
  text: string;
  irreversible: boolean;
};

export type DeletionConfirmationPolicy = {
  level: "standard";
  confirmLabel: string;
};

/**
 * Domain-owned deletion preflight. All record data, counts and consequences must
 * come from the backend; the shared component only presents this contract.
 */
export type DeletionImpactPreview = {
  snapshotToken: string;
  title: string;
  prompt: string;
  record: {
    name: string;
    identifiers: Array<{ label: string; value: string }>;
  };
  dependencies: DeletionDependency[];
  consequences: DeletionConsequence[];
  confirmation: DeletionConfirmationPolicy;
  blockedReason?: string;
};

export type DeletionConfirmationResult =
  | { status: "deleted" }
  | {
      status: "changed";
      impact: DeletionImpactPreview;
      message?: string;
    };

type DeletionConfirmDialogProps = {
  open: boolean;
  /** Open the confirmation only once its initial impact or error is available. */
  deferInitialOpen?: boolean;
  /** Presentation order only; backend dependencies and snapshot remain unchanged. */
  dependencyOrder?: readonly string[];
  variant?: "default" | "compact";
  compactDescription?: React.ReactNode;
  showRecordDetails?: boolean;
  confirmLabel?: string;
  initialFocus?: "cancel" | "confirm";
  /** Stable domain + record key. Changing it reloads an open dialog. */
  resourceKey: string;
  onOpenChange: (open: boolean) => void;
  loadImpact: (signal: AbortSignal) => Promise<DeletionImpactPreview>;
  onConfirm: (input: {
    snapshotToken: string;
    signal: AbortSignal;
  }) => Promise<DeletionConfirmationResult>;
  onDeleted?: () => void;
  formatError?: (error: unknown) => string;
};

const defaultError = () => "Não foi possível atualizar os dados. Tente novamente.";

type DialogError = {
  kind: "load" | "verify" | "submit";
  message: string;
};

export function DeletionConfirmDialog({
  open,
  deferInitialOpen = false,
  dependencyOrder,
  variant = "default",
  compactDescription,
  showRecordDetails = true,
  confirmLabel,
  initialFocus = "cancel",
  resourceKey,
  onOpenChange,
  loadImpact,
  onConfirm,
  onDeleted,
  formatError = defaultError,
}: DeletionConfirmDialogProps) {
  const compact = variant === "compact";
  const [impact, setImpact] = React.useState<DeletionImpactPreview | null>(null);
  const [phase, setPhase] = React.useState<
    "idle" | "loading" | "refreshing" | "verifying" | "submitting"
  >("idle");
  const [error, setError] = React.useState<DialogError | null>(null);
  const [changedMessage, setChangedMessage] = React.useState<string | null>(null);
  const [announcement, setAnnouncement] = React.useState("");
  const requestController = React.useRef<AbortController | null>(null);
  const submitController = React.useRef<AbortController | null>(null);
  const busyRef = React.useRef(false);
  const formatErrorRef = React.useRef(formatError);
  const loadImpactRef = React.useRef(loadImpact);
  const onConfirmRef = React.useRef(onConfirm);
  const resourceKeyRef = React.useRef(resourceKey);
  const cancelRef = React.useRef<HTMLButtonElement>(null);
  const confirmButtonId = React.useId();
  const initialFocusAppliedRef = React.useRef(false);

  React.useEffect(() => {
    formatErrorRef.current = formatError;
  }, [formatError]);

  React.useEffect(() => {
    loadImpactRef.current = loadImpact;
  }, [loadImpact]);

  React.useEffect(() => {
    onConfirmRef.current = onConfirm;
  }, [onConfirm]);

  resourceKeyRef.current = resourceKey;

  const setBusy = React.useCallback((busy: boolean) => {
    busyRef.current = busy;
  }, []);

  const replaceImpact = React.useCallback((next: DeletionImpactPreview) => {
    setImpact(next);
  }, []);

  const requestImpact = React.useCallback(
    async (mode: "initial" | "refresh") => {
      if (mode === "refresh" && busyRef.current) return;
      const started = Date.now();
      requestController.current?.abort();
      const controller = new AbortController();
      requestController.current = controller;
      setError(null);
      setChangedMessage(null);
      setPhase(mode === "initial" ? "loading" : "refreshing");
      setBusy(true);
      try {
        const next = await loadImpactRef.current(controller.signal);
        if (controller.signal.aborted) return;
        replaceImpact(next);
        setAnnouncement(
          mode === "initial" ? "Dependências carregadas." : "Dependências atualizadas.",
        );
        if (mode === "refresh") await completeManualRefreshFeedback(started);
        if (controller.signal.aborted) return;
        setPhase("idle");
      } catch (loadError) {
        if (controller.signal.aborted) return;
        setError({ kind: "load", message: formatErrorRef.current(loadError) });
        if (mode === "refresh") await completeManualRefreshFeedback(started);
        if (controller.signal.aborted) return;
        setPhase("idle");
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    },
    [replaceImpact, setBusy],
  );

  React.useEffect(() => {
    if (!open) {
      requestController.current?.abort();
      submitController.current?.abort();
      setImpact(null);
      setError(null);
      setChangedMessage(null);
      setAnnouncement("");
      setPhase("idle");
      setBusy(false);
      initialFocusAppliedRef.current = false;
      return;
    }
    submitController.current?.abort();
    setImpact(null);
    setError(null);
    setChangedMessage(null);
    void requestImpact("initial");
    return () => requestController.current?.abort();
  }, [open, requestImpact, resourceKey, setBusy]);

  React.useEffect(
    () => () => {
      requestController.current?.abort();
      submitController.current?.abort();
    },
    [],
  );

  const dependencies = impact?.dependencies ?? [];
  const orderedDependencies = dependencyOrder
    ? [...dependencies].sort((a, b) => {
        const rank = (id: string) => {
          const index = dependencyOrder.indexOf(id);
          return index < 0 ? dependencyOrder.length : index;
        };
        return rank(a.id) - rank(b.id);
      })
    : dependencies;
  const isBusy = phase !== "idle";
  const isCommitting = phase === "submitting";

  React.useEffect(() => {
    if (!open || !impact || phase !== "idle" || initialFocusAppliedRef.current) return;
    initialFocusAppliedRef.current = true;
    window.requestAnimationFrame(() => {
      const target =
        initialFocus === "confirm" && !impact.blockedReason
          ? document.getElementById(confirmButtonId)
          : cancelRef.current;
      target?.focus({ preventScroll: true });
    });
  }, [confirmButtonId, impact, initialFocus, open, phase]);
  const showChangedImpact = React.useCallback(
    (next: DeletionImpactPreview, message?: string) => {
      replaceImpact(next);
      setChangedMessage(
        message ??
          "Os vínculos mudaram desde que este diálogo foi aberto. Revise os dados atualizados antes de confirmar novamente.",
      );
      setAnnouncement("Os vínculos foram atualizados. Revise os novos dados.");
      setError(null);
      window.requestAnimationFrame(() => cancelRef.current?.focus({ preventScroll: true }));
    },
    [replaceImpact],
  );

  const handleConfirm = async () => {
    if (!impact || impact.blockedReason || busyRef.current) return;
    const controller = new AbortController();
    const operationResourceKey = resourceKeyRef.current;
    const confirmForResource = onConfirmRef.current;
    let reachedCommit = false;
    submitController.current = controller;
    setBusy(true);
    setError(null);
    setChangedMessage(null);
    setPhase("verifying");
    try {
      const latest = await loadImpactRef.current(controller.signal);
      if (controller.signal.aborted || operationResourceKey !== resourceKeyRef.current) return;
      if (latest.snapshotToken !== impact.snapshotToken) {
        showChangedImpact(latest);
        return;
      }

      reachedCommit = true;
      setPhase("submitting");
      const result = await confirmForResource({
        snapshotToken: latest.snapshotToken,
        signal: controller.signal,
      });
      if (controller.signal.aborted || operationResourceKey !== resourceKeyRef.current) return;
      if (result.status === "changed") {
        showChangedImpact(result.impact, result.message);
        return;
      }

      onOpenChange(false);
      onDeleted?.();
    } catch (submitError) {
      if (!controller.signal.aborted) {
        setError({
          kind: reachedCommit ? "submit" : "verify",
          message: formatError(submitError),
        });
      }
    } finally {
      if (!controller.signal.aborted) {
        setPhase("idle");
        setBusy(false);
      }
    }
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && isCommitting) return;
    onOpenChange(nextOpen);
  };

  const statusText =
    phase === "loading"
      ? "Carregando dependências…"
      : phase === "refreshing"
        ? "Atualizando dependências…"
        : phase === "verifying"
          ? "Verificando se os vínculos mudaram…"
          : phase === "submitting"
            ? "Excluindo…"
            : null;

  // Do not render an empty generic confirmation during the exit animation.
  if (!open) return null;

  return (
    <AlertDialog
      open={open && (!deferInitialOpen || impact !== null || error !== null)}
      onOpenChange={handleOpenChange}
    >
      <AlertDialogContent
        aria-busy={isBusy}
        overlayClassName="z-[290]"
        className={cn(
          "z-[300] flex max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] flex-col gap-0 overflow-hidden rounded-xl p-0 sm:max-h-[calc(100dvh-2rem)] sm:rounded-2xl",
          compact ? "max-w-sm" : "max-w-md",
        )}
        onEscapeKeyDown={(event) => {
          if (isCommitting) event.preventDefault();
        }}
        onOverlayClick={() => handleOpenChange(false)}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          cancelRef.current?.focus({ preventScroll: true });
        }}
      >
        <div className="flex shrink-0 items-center gap-3 border-b border-border px-4 py-3">
          <AlertDialogTitle className="min-w-0 flex-1 text-base leading-6">
            {impact?.title ?? "Confirmar exclusão"}
          </AlertDialogTitle>
          <AlertDialogDescription className="sr-only">
            Confirme os dados e os vínculos afetados antes de excluir.
          </AlertDialogDescription>
          <AlertDialogCancel
            aria-label="Fechar"
            disabled={isCommitting}
            className={cn(closeButtonClassName, "mt-0 min-h-0")}
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </AlertDialogCancel>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          <div aria-live="polite" aria-atomic="true" className="sr-only">
            {statusText ?? announcement}
          </div>

          {phase === "refreshing" ? (
            <RefreshLoading label="Atualizando dependências..." />
          ) : phase === "loading" && !impact ? (
            <LoadingState compact={compact} />
          ) : error && !impact ? (
            <ErrorState
              title="Não foi possível carregar os dados"
              error={error.message}
              actionLabel="Tentar novamente"
              onRetry={() => void requestImpact("initial")}
            />
          ) : impact ? (
            <div className="space-y-3 text-sm text-foreground">
              <ConfirmationWarning>
                <div className="min-w-0 pt-1">
                  <p className="text-muted-foreground">
                    {compact
                      ? emphasizeQuotedNames(compactDescription ?? impact.prompt)
                      : emphasizeRecordName(impact.prompt, impact.record.name)}
                  </p>
                  {!compact && showRecordDetails && (
                    <>
                      {!impact.prompt.includes(impact.record.name) && (
                        <p className="mt-1 font-semibold">Nome: &quot;{impact.record.name}&quot;</p>
                      )}
                      {impact.record.identifiers.map((identifier) => (
                        <p
                          key={`${identifier.label}:${identifier.value}`}
                          className="mt-0.5 break-words font-semibold"
                        >
                          {identifier.label}: {identifier.value}
                        </p>
                      ))}
                    </>
                  )}
                </div>
              </ConfirmationWarning>

              {changedMessage && (
                <StatusCard tone="warning" title="Dependências atualizadas">
                  {changedMessage}
                </StatusCard>
              )}

              {impact.blockedReason && (
                <StatusCard tone="warning" title="Exclusão bloqueada">
                  {impact.blockedReason}
                </StatusCard>
              )}

              {error && (
                <ErrorState
                  title={
                    error.kind === "submit"
                      ? "Não foi possível confirmar o resultado da exclusão"
                      : "Não foi possível verificar os vínculos"
                  }
                  error={error.message}
                  actionLabel="Atualizar dados"
                  onRetry={() => void requestImpact("refresh")}
                  compact
                />
              )}

              {!compact && impact.dependencies.length > 0 && (
                <section className="overflow-hidden rounded-xl border border-border bg-surface-1 px-4">
                  <ul className="divide-y divide-border">
                    {orderedDependencies.map((dependency) => (
                      <DependencyRow key={dependency.id} dependency={dependency} />
                    ))}
                  </ul>
                </section>
              )}

              {!compact && impact.consequences.length > 0 && (
                <section
                  aria-label="Consequências da exclusão"
                  className="rounded-xl border border-destructive/25 bg-destructive/10 p-3.5"
                >
                  <ul className="space-y-2">
                    {impact.consequences.map((consequence) => (
                      <li
                        key={consequence.id}
                        className="flex items-center gap-3 text-left text-sm"
                      >
                        <ConfirmationWarning icon={AlertCircle} iconBackground={false}>
                          <span>{consequence.text}</span>
                        </ConfirmationWarning>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          ) : null}
        </div>

        <div className="flex shrink-0 flex-row justify-end gap-2 border-t border-border bg-surface-1 px-4 py-3">
          <AlertDialogCancel
            ref={cancelRef}
            disabled={isCommitting}
            className="mt-0 min-h-8 min-w-20 rounded-lg"
          >
            Cancelar
          </AlertDialogCancel>
          <Button
            id={confirmButtonId}
            type="button"
            variant="destructive"
            size="sm"
            className="registration-action-button min-h-8 min-w-20 rounded-lg whitespace-normal"
            disabled={
              !impact ||
              isBusy ||
              error?.kind === "submit" ||
              !!(error && !impact) ||
              !!impact.blockedReason
            }
            onClick={() => void handleConfirm()}
          >
            {isBusy && <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />}
            {phase === "verifying"
              ? "Verificando…"
              : phase === "submitting"
                ? "Excluindo…"
                : impact?.blockedReason
                  ? "Exclusão bloqueada"
                  : (confirmLabel ?? impact?.confirmation.confirmLabel ?? "Excluir")}
          </Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function emphasizeRecordName(prompt: string, recordName: string) {
  if (!recordName || !prompt.includes(recordName)) return prompt;
  const parts = prompt.split(recordName);
  return parts.map((part, index) => (
    <React.Fragment key={`${part}:${index}`}>
      {part}
      {index < parts.length - 1 ? (
        <strong className="font-semibold text-foreground">{recordName}</strong>
      ) : null}
    </React.Fragment>
  ));
}

function LoadingState({ compact = false }: { compact?: boolean }) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-3 text-center",
        compact ? "min-h-24" : "min-h-48",
      )}
      role="status"
    >
      <LoaderCircle aria-hidden="true" className="h-6 w-6 animate-spin text-primary" />
      <div>
        <p className="font-medium text-foreground">Carregando dependências</p>
        <p className="mt-1 text-sm text-muted-foreground">
          A exclusão ficará disponível após a verificação.
        </p>
      </div>
    </div>
  );
}

function ErrorState({
  title,
  error,
  actionLabel,
  onRetry,
  compact = false,
}: {
  title: string;
  error: string;
  actionLabel: string;
  onRetry: () => void;
  compact?: boolean;
}) {
  return (
    <div
      role="alert"
      className={cn(
        "rounded-xl border border-destructive/30 bg-destructive/10 p-3.5",
        !compact && "my-8 text-center",
      )}
    >
      <p className="font-semibold text-foreground">{title}</p>
      <p className="mt-1 text-sm text-muted-foreground">{error}</p>
      <Button type="button" variant="secondary" size="sm" className="mt-3" onClick={onRetry}>
        <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
        {actionLabel}
      </Button>
    </div>
  );
}

function StatusCard({
  title,
  children,
  tone,
}: {
  title: string;
  children: React.ReactNode;
  tone: "warning";
}) {
  return (
    <div
      role="status"
      className={cn(
        "rounded-xl border p-3.5",
        tone === "warning" && "border-amber-500/30 bg-amber-500/10",
      )}
    >
      <p className="font-semibold text-foreground">{title}</p>
      <p className="mt-1 text-sm text-muted-foreground">{children}</p>
    </div>
  );
}

function DependencyRow({ dependency }: { dependency: DeletionDependency }) {
  const Icon = deletionDependencyIcon(dependency.id, dependency.label);
  return (
    <li className="flex min-h-12 items-center gap-3 py-3">
      <Icon aria-hidden="true" className="h-5 w-5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 font-medium">{dependency.label}</span>
      <span className="font-semibold tabular-nums">{dependency.count}</span>
    </li>
  );
}
