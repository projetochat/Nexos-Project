import type React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button, Select } from "@/components/ui-kit";

type GridPaginationFooterProps = {
  visible: React.ReactNode;
  total: React.ReactNode;
  page: number;
  totalPages: number;
  pageSize: number;
  onPage: (page: number) => void;
  onPageSize: (pageSize: number) => void;
  pageSizeOptions?: readonly number[];
  suffix?: string;
  placement?: "integrated" | "cards";
  ariaLabelPrefix?: string;
  pageSizeLabel?: string;
  disabled?: boolean;
  as?: "div" | "footer";
  navigationDisabled?: boolean;
  selectAttributes?: Record<`data-${string}`, string | boolean>;
  footerAttributes?: React.HTMLAttributes<HTMLDivElement> &
    Record<`data-${string}`, string | boolean>;
};

export function GridPaginationFooter({
  visible,
  total,
  page,
  totalPages,
  pageSize,
  onPage,
  onPageSize,
  pageSizeOptions = [10, 25, 50],
  suffix,
  ariaLabelPrefix = "",
  disabled = false,
  footerAttributes,
  selectAttributes,
  pageSizeLabel,
  placement = "integrated",
  as: Container = "div",
  navigationDisabled = false,
}: GridPaginationFooterProps) {
  const { className = "", ...rootAttributes } = footerAttributes ?? {};
  return (
    <Container
      {...rootAttributes}
      data-listing-footer
      data-pagination-placement={placement}
      className={`flex items-center justify-between gap-2 border-t border-border bg-secondary px-3 py-1.5 text-xs text-muted-foreground sm:px-4 ${placement === "cards" ? "mt-3 overflow-hidden rounded-xl border shadow-card" : ""} ${className}`}
    >
      <div className="flex min-w-0 items-center gap-2">
        <span className="shrink-0 leading-tight sm:leading-normal">
          <span className="inline">Mostrando</span>
          <span className="inline">
            {" "}
            {visible} de {total}
            {suffix ? ` ${suffix}` : ""}
          </span>
        </span>
        <div className="w-16 shrink-0">
          <Select
            {...selectAttributes}
            disabled={disabled}
            value={String(pageSize)}
            onChange={(event) => onPageSize(Number(event.target.value))}
            className="!h-6 !min-h-6 !w-full !rounded-md !px-2 !py-0 !pr-6 !text-xs"
            aria-label={
              pageSizeLabel ?? `Itens por página${ariaLabelPrefix ? ` de ${ariaLabelPrefix}` : ""}`
            }
          >
            {pageSizeOptions.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </Select>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1 sm:gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="!h-7 !min-h-7 !w-7 !p-0"
          aria-label={`Página anterior${ariaLabelPrefix ? ` de ${ariaLabelPrefix}` : ""}`}
          disabled={disabled || navigationDisabled || page <= 1}
          onClick={() => onPage(page - 1)}
        >
          <ChevronLeft className="h-3.5 w-3.5" />
        </Button>
        <span className="font-mono">
          {page} / {totalPages}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="!h-7 !min-h-7 !w-7 !p-0"
          aria-label={`Próxima página${ariaLabelPrefix ? ` de ${ariaLabelPrefix}` : ""}`}
          disabled={disabled || navigationDisabled || page >= totalPages}
          onClick={() => onPage(page + 1)}
        >
          <ChevronRight className="h-3.5 w-3.5" />
        </Button>
      </div>
    </Container>
  );
}
