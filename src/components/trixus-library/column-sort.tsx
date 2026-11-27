import * as React from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
export function ColumnSortButton({
  label,
  direction,
  onClick,
}: {
  label: string;
  direction?: "asc" | "desc";
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      data-column-header-sort
      onClick={onClick}
      aria-label={`Ordenar por ${label}`}
      className="w-full bg-transparent text-inherit"
      style={{
        textAlign: "inherit",
        font: "inherit",
        letterSpacing: "inherit",
        textTransform: "inherit",
      }}
    >
      <span className="relative inline-block">
        {label}
        <span
          aria-hidden="true"
          className={`absolute left-full top-1/2 ml-0.5 inline-flex h-3 w-3 -translate-y-1/2 ${direction ? "" : "invisible"}`}
        >
          {direction === "desc" ? (
            <ArrowDown className="h-3 w-3" />
          ) : (
            <ArrowUp className="h-3 w-3" />
          )}
        </span>
      </span>
    </button>
  );
}
