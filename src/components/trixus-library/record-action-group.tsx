import * as React from "react";
import { MoreVertical } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

type Action = { element: HTMLElement; label: string; disabled: boolean };
/** Keeps the authorized original controls mounted; compact items invoke those same controls. */
export function RecordActionGroup({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const container = React.useRef<HTMLDivElement>(null);
  const controls = React.useRef<HTMLDivElement>(null);
  const [nested, setNested] = React.useState(false);
  const [compact, setCompact] = React.useState(false);
  const [actions, setActions] = React.useState<Action[]>([]);
  React.useLayoutEffect(() => {
    const host = container.current,
      row = controls.current;
    if (!host || !row) return;
    const measure = () => {
      const hasNested = !!row.querySelector("[data-adaptive-record-actions]");
      setNested(hasNested);
      if (hasNested) {
        setCompact(false);
        return;
      }
      const displayed = (element: HTMLElement) => {
        for (
          let current: HTMLElement | null = element;
          current && current !== row;
          current = current.parentElement
        )
          if (current.hidden || getComputedStyle(current).display === "none") return false;
        return true;
      };
      const next = Array.from(row.querySelectorAll<HTMLElement>("button,a[href]"))
        .filter(displayed)
        .map((element) => ({
          element,
          label:
            element.getAttribute("title") ||
            element.getAttribute("aria-label") ||
            element.textContent?.trim() ||
            "Ação",
          disabled:
            element instanceof HTMLButtonElement
              ? element.matches(":disabled")
              : element.getAttribute("aria-disabled") === "true",
        }));
      const natural = row.scrollWidth;
      let available = host.clientWidth;
      const table = host.closest("table"),
        cell = host.closest("td");
      if (table && cell) {
        let viewport: HTMLElement | null = table.parentElement;
        while (viewport && !/(auto|scroll)/.test(getComputedStyle(viewport).overflowX))
          viewport = viewport.parentElement;
        if (viewport)
          available = Math.min(
            available,
            viewport.clientWidth -
              (table.getBoundingClientRect().width - cell.getBoundingClientRect().width),
          );
      }
      setCompact(next.length > 0 && natural > Math.max(36, available) + 1);
      setActions((previous) =>
        previous.length === next.length &&
        previous.every(
          (item, i) =>
            item.element === next[i].element &&
            item.label === next[i].label &&
            item.disabled === next[i].disabled,
        )
          ? previous
          : next,
      );
    };
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    for (const element of [
      host,
      row,
      host.parentElement,
      host.closest("table"),
      host.closest("table")?.parentElement,
    ])
      if (element) resize?.observe(element);
    const mutation = new MutationObserver(measure);
    mutation.observe(row, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: [
        "disabled",
        "aria-disabled",
        "aria-label",
        "title",
        "hidden",
        "class",
        "style",
        "href",
      ],
    });
    for (let parent = host.parentElement; parent; parent = parent.parentElement)
      if (parent instanceof HTMLFieldSetElement)
        mutation.observe(parent, { attributes: true, attributeFilter: ["disabled"] });
    window.addEventListener("resize", measure);
    measure();
    return () => {
      resize?.disconnect();
      mutation.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);
  return (
    <div
      ref={container}
      className={`relative flex min-w-9 max-w-full flex-1 items-center justify-end ${className}`}
      data-adaptive-record-actions={compact ? "menu" : "buttons"}
    >
      <div
        ref={controls}
        className={nested ? "contents" : "flex w-max shrink-0 items-center justify-end gap-1"}
        aria-hidden={compact || undefined}
        style={
          compact
            ? { position: "absolute", visibility: "hidden", pointerEvents: "none" }
            : undefined
        }
      >
        {children}
      </div>
      {compact && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              title="Ações"
              aria-label="Ações"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-1 hover:bg-surface-2"
              onClick={(event) => event.stopPropagation()}
            >
              <MoreVertical className="h-4 w-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" onClick={(event) => event.stopPropagation()}>
            {actions.map((action, index) => (
              <DropdownMenuItem
                key={index}
                disabled={action.disabled}
                onSelect={() => {
                  if (action.element.isConnected && !action.disabled) action.element.click();
                }}
              >
                {action.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}
