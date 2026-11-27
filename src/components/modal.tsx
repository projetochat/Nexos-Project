import { emphasizeQuotedNames } from "@/lib/quoted-name";
import { WIZARD_MODAL } from "./wizard-library/styles";
import { WizardAppearanceContext } from "./wizard-library/context";
import * as React from "react";
import { createPortal } from "react-dom";
import { ConfirmationWarning } from "./trixus-library/confirmation-warning";
import { Button, CloseButton } from "./ui-kit";

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  size = "md",
  className,
  footer,
  initialFocus,
  closeOnBackdrop = true,
  dismissible = true,
  layerClassName = "z-[200]",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: React.ReactNode;
  children?: React.ReactNode;
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
  footer?: React.ReactNode;
  initialFocus?: string;
  closeOnBackdrop?: boolean;
  dismissible?: boolean;
  layerClassName?: string;
}) {
  const wizardAppearance = React.useContext(WizardAppearanceContext);
  const dialogRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!open || !initialFocus) return;
    const frame = window.requestAnimationFrame(() => {
      dialogRef.current?.querySelector<HTMLElement>(initialFocus)?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open, initialFocus]);

  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      const dialogs = document.querySelectorAll('[role="dialog"][aria-modal="true"]');
      if (dismissible && e.key === "Escape" && dialogs[dialogs.length - 1] === dialogRef.current)
        onClose();
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [dismissible, open, onClose]);

  if (!open) return null;

  const widths: Record<string, string> = {
    sm: "max-w-sm",
    md: "max-w-md",
    lg: "max-w-2xl",
    xl: "max-w-6xl",
  };

  if (typeof document === "undefined") return null;

  const handleBackdropClick = (event: React.MouseEvent<HTMLDivElement>) => {
    const activeElement = document.activeElement;
    if (
      activeElement instanceof HTMLInputElement &&
      activeElement.type === "color" &&
      dialogRef.current?.contains(activeElement)
    ) {
      // Native color pickers live outside the DOM. A click used to dismiss the
      // picker can therefore reach this backdrop; consume that click and only
      // release the color input's focus, keeping the parent modal open.
      event.preventDefault();
      activeElement.blur();
      return;
    }
    onClose();
  };

  return createPortal(
    <div className={`fixed inset-0 flex items-center justify-center p-2 sm:p-4 ${layerClassName}`}>
      <div
        data-modal-backdrop
        className="absolute inset-0 bg-black/[0.4165875]"
        onClick={dismissible && closeOnBackdrop ? handleBackdropClick : undefined}
      />
      <div
        data-wizard-library={wizardAppearance || undefined}
        role="dialog"
        ref={dialogRef}
        aria-modal="true"
        className={
          wizardAppearance
            ? `${WIZARD_MODAL.frame} ${WIZARD_MODAL.widths[size]} ${className ?? ""}`
            : `relative z-10 flex max-h-[calc(100dvh-1rem)] min-w-0 w-full ${wizardAppearance ? WIZARD_MODAL.widths[size] : widths[size]} flex-col overflow-hidden rounded-xl border border-border bg-card shadow-2xl sm:max-h-[calc(100dvh-2rem)] sm:rounded-2xl ${className ?? ""}`
        }
      >
        <div
          className={
            wizardAppearance
              ? WIZARD_MODAL.header
              : "flex shrink-0 items-start justify-between gap-3 border-b border-border px-4 py-3 sm:gap-3 sm:px-6 sm:py-4"
          }
        >
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold">{title}</h2>
            {description && (
              <p className="mt-0.5 truncate text-xs text-muted-foreground">
                {emphasizeQuotedNames(description)}
              </p>
            )}
          </div>
          {dismissible && <CloseButton onClick={onClose} />}
        </div>
        <div
          className={
            wizardAppearance
              ? WIZARD_MODAL.body
              : "min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto px-4 py-4 sm:px-6 sm:py-5"
          }
        >
          {children}
        </div>
        {footer && (
          <div
            className={
              wizardAppearance
                ? WIZARD_MODAL.footer
                : "flex shrink-0 items-center justify-end gap-2 border-t border-border bg-surface-1 px-4 py-3 sm:px-6"
            }
          >
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Confirmar",
  cancelLabel = "Cancelar",
  pendingLabel,
  destructive,
  accent,
  layerClassName,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  description?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  pendingLabel?: string;
  destructive?: boolean;
  accent?: "destructive" | "primary";
  layerClassName?: string;
  onConfirm: () => void | null | Promise<void>;
  onClose: () => void;
}) {
  const [submitting, setSubmitting] = React.useState(false);
  const deleteAction = /^excluir\b/i.test(confirmLabel.trim());

  const confirm = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await onConfirm();
      onClose();
    } catch {
      // The caller owns the error message; keep the dialog open for another attempt.
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      dismissible={!submitting}
      layerClassName={layerClassName}
      initialFocus={
        destructive || /excluir|remover/i.test(confirmLabel) ? "[data-confirm-action]" : undefined
      }
      footer={
        <>
          <Button
            variant="ghost"
            size="sm"
            className={deleteAction ? "min-h-8 rounded-lg sm:min-w-20" : undefined}
            disabled={submitting}
            onClick={onClose}
          >
            {cancelLabel}
          </Button>
          <Button
            variant={
              deleteAction || (destructive && accent !== "primary") ? "destructive" : "primary"
            }
            size="sm"
            autoFocus={destructive || /excluir|remover/i.test(confirmLabel)}
            data-confirm-action
            data-delete-confirm={deleteAction || undefined}
            disabled={submitting}
            className={`${deleteAction ? "min-h-8 rounded-lg sm:min-w-20 " : ""}focus:ring-2 focus:ring-blue-400 focus:ring-offset-2 focus:ring-offset-card`}
            onClick={() => void confirm()}
          >
            {submitting
              ? (pendingLabel ?? (deleteAction ? "Excluindo…" : "Processando…"))
              : confirmLabel}
          </Button>
        </>
      }
    >
      <div className="flex items-center gap-3 text-left">
        {destructive ? (
          <ConfirmationWarning tone={accent === "primary" ? "primary" : "destructive"}>
            {typeof description === "string" ? (
              <p className="whitespace-pre-line text-sm text-muted-foreground">
                {emphasizeQuotedNames(description)}
              </p>
            ) : (
              description
            )}
          </ConfirmationWarning>
        ) : (
          <>
            {typeof description === "string" ? (
              <p className="whitespace-pre-line text-sm text-muted-foreground">
                {emphasizeQuotedNames(description)}
              </p>
            ) : (
              <div className="min-w-0 text-sm text-muted-foreground">{description}</div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
