import type React from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui-kit";
import {
  useManualRefresh,
  MANUAL_REFRESH_FEEDBACK_MS,
  type ManualRefreshController,
} from "@/hooks/use-manual-refresh";
export function RefreshButton({
  refresh,
  onRefresh,
  fetching = false,
  disabled = false,
  iconOnly = false,
  context = "page",
  label = "Atualizar",
  title = label,
  errorMessage,
}: {
  refresh?: ManualRefreshController;
  onRefresh: () => unknown | Promise<unknown>;
  fetching?: boolean;
  disabled?: boolean;
  iconOnly?: boolean;
  context?: "page" | "card";
  label?: string;
  title?: string;
  errorMessage?: string | null;
}) {
  const localRefresh = useManualRefresh(
    errorMessage,
    context === "card" ? 0 : MANUAL_REFRESH_FEEDBACK_MS,
  );
  const activeRefresh = context === "card" ? localRefresh : (refresh ?? localRefresh);
  const busy = activeRefresh.refreshing || fetching;
  const onlyIcon = iconOnly || context === "card";
  return (
    <Button
      data-normal-surface-control
      type="button"
      variant="secondary"
      size={context === "card" ? "sm" : onlyIcon ? "icon" : "sm"}
      className={context === "card" ? "record-action-button group w-9 px-0" : undefined}
      onClick={() => void activeRefresh.run(onRefresh)}
      disabled={disabled || busy}
      title={title}
      aria-label={onlyIcon ? label : undefined}
      aria-busy={busy}
    >
      <RefreshCw
        aria-hidden="true"
        className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""} ${context === "card" ? "transition-transform duration-500 group-hover:rotate-[720deg]" : ""}`}
      />
      {!onlyIcon && (activeRefresh.refreshing ? "Atualizando..." : label)}
    </Button>
  );
}
/** Neutral status for contexts without previously loaded content; never invent dashboard cards. */
export function RefreshLoading({ label = "Atualizando conteúdo..." }: { label?: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground"
    >
      <RefreshCw aria-hidden="true" className="h-4 w-4 animate-spin" />
      {label}
    </div>
  );
}
/** Mask the actual layout with contextual skeletons, preserving drafts, dimensions and selection. */
export function RefreshContent({
  refreshing,
  children,
}: {
  refreshing: boolean;
  children: React.ReactNode;
}) {
  return (
    <>
      {refreshing && (
        <span role="status" aria-live="polite" className="sr-only">
          Atualizando conteúdo...
        </span>
      )}
      <div
        data-refresh-content
        aria-busy={refreshing || undefined}
        inert={refreshing || undefined}
        className="contents"
        aria-hidden={refreshing || undefined}
      >
        {children}
      </div>
    </>
  );
}
