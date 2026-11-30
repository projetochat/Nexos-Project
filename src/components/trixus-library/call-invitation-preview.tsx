import { Video, X } from "lucide-react";
import { Button } from "../ui-kit";
/** Pending composer attachment: no session creation, permission prompt or transmission. */
export function CallInvitationPreview({
  disabled,
  onRemove,
  error,
}: {
  disabled: boolean;
  onRemove: () => void;
  error?: string;
}) {
  return (
    <div
      className="mb-2 grid min-w-0 grid-cols-[32px_minmax(0,1fr)_32px] items-center gap-x-2 gap-y-2 rounded-lg border border-primary bg-card p-3 shadow-card sm:grid-cols-[40px_minmax(0,1fr)_32px]"
      aria-label="Convite de chamada preparado"
    >
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface-2 sm:size-10">
        <Video className="size-5" />
      </span>
      <div className="min-w-0">
        <p className="text-sm font-medium leading-5">Convite para chamada TRIXUS</p>
        <p className="text-xs leading-4 text-muted-foreground">Aguardando envio</p>
        {error && (
          <p role="alert" className="text-xs leading-4 text-destructive">
            {error}
          </p>
        )}
      </div>
      <Button
        className="col-start-3 row-start-1 !size-8 shrink-0"
        variant="ghost"
        size="icon"
        aria-label="Remover convite de chamada"
        disabled={disabled}
        onClick={onRemove}
      >
        <X className="size-4" />
      </Button>
    </div>
  );
}
