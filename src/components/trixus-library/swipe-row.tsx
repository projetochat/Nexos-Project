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
  onClick: () => void | Promise<void>;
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
  const [offset, setOffset] = React.useState<number | null>(null);
  const [exiting, setExiting] = React.useState(false);
  const busy = React.useRef(false);
  const exitTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  React.useEffect(
    () => () => {
      if (exitTimer.current) clearTimeout(exitTimer.current);
    },
    [],
  );
  React.useEffect(() => {
    swipeRowClosers.set(rowId, () => {
      if (!busy.current) {
        setOpen(false);
        setMenuOpen(false);
        setOffset(null);
        origin.current = null;
      }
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
  const revealWidth = actionSlots * 72;
  const distance = offset ?? (open ? revealWidth : 0);
  const extraDistance = Math.max(0, distance - revealWidth);
  const secondaryWidth = Math.max(0, 72 - extraDistance);
  const origin = React.useRef<{ x: number; y: number; offset: number } | null>(null);
  const dragged = React.useRef(false);
  const executePrimary = () => {
    if (!primary || busy.current) return;
    busy.current = true;
    setMenuOpen(false);
    setExiting(true);
    // Keep the row's height until its horizontal exit finishes, before changing the list.
    exitTimer.current = setTimeout(() => {
      exitTimer.current = null;
      void Promise.resolve()
        .then(() => primary.onClick())
        .finally(() => {
          busy.current = false;
          setExiting(false);
          setOpen(false);
          setOffset(null);
        })
        .catch(() => {
          /* The caller owns its action error feedback. */
        });
    }, 220);
  };
  return (
    <div
      className="relative flex min-w-0 flex-1 overflow-hidden"
      style={{
        touchAction: "pan-y",
        transform: exiting ? "translateX(-100%)" : undefined,
        transition: exiting ? "transform 220ms ease-out" : undefined,
      }}
      onPointerDown={(event) => {
        if (
          event.pointerType !== "touch" ||
          actionSlots === 0 ||
          busy.current ||
          (event.target as HTMLElement).closest("button, [role=menu]")
        )
          return;
        origin.current = { x: event.clientX, y: event.clientY, offset: open ? revealWidth : 0 };
        dragged.current = false;
      }}
      onPointerMove={(event) => {
        if (!origin.current) return;
        const dx = event.clientX - origin.current.x,
          dy = event.clientY - origin.current.y;
        if (!dragged.current && Math.abs(dy) > Math.abs(dx)) {
          origin.current = null;
          setOffset(null);
          return;
        }
        if (Math.abs(dx) > 8) {
          dragged.current = true;
          if (dx < 0) {
            for (const [id, close] of swipeRowClosers) if (id !== rowId) close();
          }
          if (
            event.nativeEvent.isTrusted &&
            !event.currentTarget.hasPointerCapture?.(event.pointerId)
          )
            event.currentTarget.setPointerCapture?.(event.pointerId);
          setMenuOpen(false);
          const width = event.currentTarget.getBoundingClientRect().width || revealWidth;
          setOffset(Math.min(width, Math.max(0, origin.current.offset - dx)));
          setOpen(origin.current.offset - dx > 0);
        }
      }}
      onPointerUp={(event) => {
        const start = origin.current;
        origin.current = null;
        if (!start || busy.current) return;
        setOffset(null);
        const dx = event.clientX - start.x;
        const dy = event.clientY - start.y;
        const threshold = Math.max(120, event.currentTarget.getBoundingClientRect().width * 0.6);
        if (executeOnFullSwipe && primary && dx <= -threshold && Math.abs(dx) > Math.abs(dy)) {
          dragged.current = true;
          setOffset(event.currentTarget.getBoundingClientRect().width);
          executePrimary();
        } else if (dragged.current) {
          setOpen(start.offset - dx > 40);
        }
      }}
      onPointerCancel={() => {
        origin.current = null;
        setOffset(null);
        setOpen(false);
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
        style={{
          width: Math.max(revealWidth, distance),
          visibility: open ? "visible" : "hidden",
          pointerEvents: open && !exiting ? "auto" : "none",
        }}
      >
        {secondary.length > 0 && (
          <DropdownMenu modal={false} open={open && menuOpen} onOpenChange={setMenuOpen}>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                disabled={!open || exiting}
                tabIndex={open ? 0 : -1}
                aria-hidden={!open}
                aria-label="Mais opções da conversa"
                style={{
                  width: secondaryWidth,
                  overflow: "hidden",
                  opacity: secondaryWidth / 72,
                  flexShrink: 0,
                }}
                className="flex flex-col items-center justify-center gap-1 bg-slate-200 px-1 text-xs text-slate-800"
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
            disabled={!open || exiting}
            tabIndex={open ? 0 : -1}
            aria-hidden={!open}
            style={{ flex: "1 0 72px" }}
            className={`flex flex-col items-center justify-center gap-1 px-1 text-xs ${action.tone === "danger" ? "bg-red-100 text-red-800" : action.tone === "warning" ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"}`}
            onClick={() => {
              if (executeOnFullSwipe && action === primary) executePrimary();
              else {
                setOpen(false);
                void action.onClick();
              }
            }}
          >
            {action.icon}
            {action.label}
          </button>
        ))}
      </div>
      <div
        className="relative z-10 flex min-w-0 flex-1 bg-surface-1 transition-transform md:!transform-none"
        style={{
          transform: distance ? `translateX(-${distance}px)` : undefined,
          transition: offset !== null ? "none" : undefined,
        }}
      >
        {children}
      </div>
    </div>
  );
}
