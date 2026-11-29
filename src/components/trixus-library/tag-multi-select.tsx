import * as React from "react";
import { Check, ChevronDown, Tag, X } from "lucide-react";
import { useSelectorDismiss } from "./use-selector-dismiss";

export function TagMultiSelect({
  tags,
  selectedIds,
  onChange,
  placement = "up",
  flow = false,
}: {
  tags: Array<{ id: string; nome: string; cor?: string | null }>;
  selectedIds: string[];
  onChange: (ids: string[]) => void;
  placement?: "up" | "down";
  flow?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const selectedTags = tags.filter((tag) => selectedIds.includes(tag.id));
  const hasSelection = selectedIds.length > 0;

  useSelectorDismiss(open, [rootRef], () => setOpen(false));

  const toggle = (id: string) => {
    onChange(
      selectedIds.includes(id) ? selectedIds.filter((item) => item !== id) : [...selectedIds, id],
    );
  };
  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        className="flex min-h-10 w-full items-center justify-between gap-2 rounded-lg border border-border bg-surface-1 px-3 py-2 text-left text-sm text-foreground outline-none transition focus:border-primary"
      >
        <span className="flex min-w-0 flex-1 flex-wrap gap-1.5">
          {selectedTags.length === 0 ? (
            <span className="text-foreground">- Selecione -</span>
          ) : (
            selectedTags.map((tag) => (
              <span
                key={tag.id}
                className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium"
                style={{
                  backgroundColor: `${tag.cor ?? "#3B82F6"}1f`,
                  borderColor: `${tag.cor ?? "#3B82F6"}66`,
                  color: "var(--foreground)",
                }}
              >
                <Tag
                  className="h-[16.698px] w-[16.698px] shrink-0"
                  style={{ color: "#FFFFFF", fill: tag.cor ?? "#3B82F6" }}
                />
                {tag.nome}
              </span>
            ))
          )}
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
      </button>
      {open && (
        <div
          className={`${flow ? "relative z-[9999] mt-2" : `absolute right-0 z-[9999] ${placement === "down" ? "top-full mt-2" : "bottom-full mb-2"}`} flex max-h-[min(27rem,calc(100vh-8rem))] w-full max-w-[calc(100vw-3rem)] flex-col overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-xl sm:max-h-[min(15rem,calc(100vh-8rem))]`}
        >
          <div className="grid max-h-[22rem] min-h-0 grid-cols-1 gap-1 overflow-y-auto overflow-x-hidden p-1 sm:max-h-[11.5rem] sm:grid-cols-2">
            {tags.map((tag) => {
              const active = selectedIds.includes(tag.id);
              return (
                <button
                  key={tag.id}
                  type="button"
                  onClick={() => toggle(tag.id)}
                  className="flex min-w-0 items-center gap-2 rounded-md px-2 py-2 text-left text-sm text-foreground hover:bg-surface-1"
                >
                  <span
                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${active ? "border-primary bg-primary text-white" : "border-border"}`}
                  >
                    {active && <Check className="h-3 w-3" />}
                  </span>
                  <span
                    className="inline-flex min-w-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium"
                    style={{
                      backgroundColor: `${tag.cor ?? "#3B82F6"}1f`,
                      borderColor: `${tag.cor ?? "#3B82F6"}66`,
                      color: "var(--foreground)",
                    }}
                  >
                    <Tag
                      className="h-[16.698px] w-[16.698px] shrink-0"
                      style={{ color: "#FFFFFF", fill: tag.cor ?? "#3B82F6" }}
                    />
                    <span className="truncate">{tag.nome}</span>
                  </span>
                </button>
              );
            })}
            {tags.length === 0 && (
              <div className="col-span-full px-2 py-3 text-center text-xs text-muted-foreground">
                Nenhuma etiqueta cadastrada.
              </div>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2 border-t border-border bg-popover p-2">
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onChange(hasSelection ? [] : tags.map((tag) => tag.id));
              }}
              disabled={!hasSelection && tags.length === 0}
              className={
                "flex items-center justify-center gap-1 rounded-md border px-2 py-2 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-45 " +
                (hasSelection
                  ? "border-destructive bg-destructive/10 text-foreground hover:bg-destructive/20"
                  : "border-success bg-success/10 text-foreground hover:bg-success/20")
              }
            >
              {hasSelection ? (
                <>
                  <X className="h-3 w-3" /> Limpar seleção
                </>
              ) : (
                <>
                  <Check className="h-3 w-3" /> Selecionar todos
                </>
              )}
            </button>
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                setOpen(false);
              }}
              className="flex items-center justify-center gap-1 rounded-md border border-primary bg-primary/10 px-2 py-2 text-xs font-medium text-foreground transition hover:bg-primary/20"
            >
              <Check className="h-3 w-3" /> Confirmar seleção
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
