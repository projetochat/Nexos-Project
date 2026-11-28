import * as React from "react";
import { Ellipsis } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
export type SwipeRowAction = {
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
  tone?: "danger" | "warning" | "success";
};
const swipeRowClosers = new Map<string, () => void>();

/** A short swipe reveals actions; an opted-in full swipe executes the primary action. */
export function SwipeRow({
  children,
  actions,
  primaryActionLabel,
  executeOnFullSwipe = false,
}: {
  children: React.ReactNode;
  actions: SwipeRowAction[];
  primaryActionLabel?: string;
  executeOnFullSwipe?: boolean;
}) {
  const rowId = React.useId();
  React.useEffect(() => {
    swipeRowClosers.set(rowId, () => {
      setOpen(false);
      setMenuOpen(false);
    });
    return () => {
      swipeRowClosers.delete(rowId);
    };
  }, [rowId]);
  const [open, setOpen] = React.useState(false);
  const [menuOpen, setMenuOpen] = React.useState(false);
  const primary = actions.find((action) => action.label === primaryActionLabel);
  const secondary = primaryActionLabel ? actions.filter((action) => action !== primary) : [];
  const visibleActions = primaryActionLabel ? (primary ? [primary] : []) : actions;
  const actionSlots = visibleActions.length + (secondary.length ? 1 : 0);
  const origin = React.useRef<{ x: number; y: number } | null>(null);
  const dragged = React.useRef(false);
  return (
    <div
      className="relative flex min-w-0 flex-1 overflow-hidden"
      style={{ touchAction: "pan-y" }}
      onPointerDown={(event) => {
        if (event.pointerType !== "touch") return;
        origin.current = { x: event.clientX, y: event.clientY };
        dragged.current = false;
      }}
      onPointerMove={(event) => {
        if (!origin.current) return;
        const dx = event.clientX - origin.current.x,
          dy = event.clientY - origin.current.y;
        if (Math.abs(dy) > Math.abs(dx)) {
          origin.current = null;
          return;
        }
        if (Math.abs(dx) > 40) {
          dragged.current = true;
          if (dx < 0) {
            for (const [id, close] of swipeRowClosers) if (id !== rowId) close();
          }
          setOpen(dx < 0);
        }
      }}
      onPointerUp={(event) => {
        const start = origin.current;
        origin.current = null;
        if (!start || !executeOnFullSwipe || !primary) return;
        const dx = event.clientX - start.x;
        const dy = event.clientY - start.y;
        const threshold = Math.max(120, event.currentTarget.getBoundingClientRect().width * 0.6);
        if (dx <= -threshold && Math.abs(dx) > Math.abs(dy)) {
          dragged.current = true;
          setOpen(false);
          setMenuOpen(false);
          primary.onClick();
        }
      }}
      onPointerCancel={() => {
        origin.current = null;
      }}
      onClickCapture={(event) => {
        if (dragged.current) {
          event.preventDefault();
          event.stopPropagation();
          dragged.current = false;
        }
      }}
    >
      <div
        className="absolute inset-y-0 right-0 flex md:hidden"
        style={{ visibility: open ? "visible" : "hidden", pointerEvents: open ? "auto" : "none" }}
      >
        {secondary.length > 0 && (
          <DropdownMenu modal={false} open={open && menuOpen} onOpenChange={setMenuOpen}>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                disabled={!open}
                tabIndex={open ? 0 : -1}
                aria-hidden={!open}
                aria-label="Mais opções da conversa"
                className="flex w-[72px] flex-col items-center justify-center gap-1 bg-slate-200 px-1 text-xs text-slate-800"
              >
                <Ellipsis className="h-4 w-4" aria-hidden="true" />
                Mais
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {secondary.map((action) => (
                <DropdownMenuItem
                  key={action.label}
                  onSelect={() => {
                    setMenuOpen(false);
                    setOpen(false);
                    action.onClick();
                  }}
                >
                  {action.icon}
                  {action.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        {visibleActions.map((action) => (
          <button
            key={action.label}
            type="button"
            disabled={!open}
            tabIndex={open ? 0 : -1}
            aria-hidden={!open}
            className={`flex w-[72px] flex-col items-center justify-center gap-1 px-1 text-xs ${action.tone === "danger" ? "bg-red-100 text-red-800" : action.tone === "warning" ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"}`}
            onClick={() => {
              setOpen(false);
              action.onClick();
            }}
          >
            {action.icon}
            {action.label}
          </button>
        ))}
      </div>
      <div
        className="relative z-10 flex min-w-0 flex-1 bg-surface-1 transition-transform md:!transform-none"
        style={{ transform: open ? `translateX(-${actionSlots * 72}px)` : undefined }}
      >
        {children}
      </div>
    </div>
  );
}
