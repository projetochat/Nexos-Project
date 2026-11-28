import { useSelectorDismiss } from "@/components/trixus-library/use-selector-dismiss";
import * as React from "react";
import { createPortal } from "react-dom";
import { ChevronDown } from "lucide-react";
import { Input } from "@/components/ui-kit";
type Option = { id: string; name: string };
/** One visible input; asynchronous options and pagination stay inside its popup. */
export function SearchableSelect({
  label,
  value,
  options,
  selectedName,
  query,
  onQuery,
  onChange,
  disabled = false,
  required = false,
  loading = false,
  error,
  placeholder = "Selecione...",
  emptyLabel,
  footer,
  fixedFooter = false,
  closeOnFooterClick = false,
  className = "",
  invalid = false,
  portal = false,
  renderOption,
  leading,
  defaultOpen = false,
}: {
  label: string;
  value: string;
  options: readonly Option[];
  selectedName?: string;
  query: string;
  onQuery: (query: string) => void;
  onChange: (id: string) => void;
  disabled?: boolean;
  required?: boolean;
  loading?: boolean;
  error?: string;
  placeholder?: string;
  emptyLabel?: string;
  footer?: React.ReactNode;
  fixedFooter?: boolean;
  /** Opt in when a footer action opens another dialog instead of loading more options. */
  closeOnFooterClick?: boolean;
  className?: string;
  invalid?: boolean;
  portal?: boolean;
  renderOption?: (option: Option) => React.ReactNode;
  leading?: React.ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = React.useState(defaultOpen),
    [highlight, setHighlight] = React.useState(0);
  const [chosen, setChosen] = React.useState<Option | null>(null);
  const id = React.useId();
  const anchor = React.useRef<HTMLDivElement>(null);
  const popupRef = React.useRef<HTMLDivElement>(null);
  const [position, setPosition] = React.useState<React.CSSProperties>();
  const selected =
    options.find((row) => row.id === value)?.name ??
    selectedName ??
    (chosen?.id === value ? chosen.name : "");
  const visible = open && !disabled;
  useSelectorDismiss(visible, [anchor, popupRef], () => {
    setOpen(false);
    onQuery("");
  });
  const choose = (row: Option) => {
    setChosen(row);
    onChange(row.id);
    setOpen(false);
    onQuery("");
  };
  React.useEffect(() => {
    setHighlight(0);
  }, [query]);
  React.useLayoutEffect(() => {
    if (!portal || !visible) return;
    const place = () => {
      const box = anchor.current?.getBoundingClientRect();
      if (!box) return;
      const width = Math.min(Math.max(192, box.width), window.innerWidth - 16),
        below = window.innerHeight - box.bottom - 8,
        above = box.top - 8;
      const down = below >= Math.min(256, above);
      const height = Math.max(32, Math.min(256, down ? below : above));
      setPosition({
        position: "fixed",
        left: Math.max(8, Math.min(box.left, window.innerWidth - width - 8)),
        ...(down ? { top: box.bottom + 4 } : { bottom: window.innerHeight - box.top + 4 }),
        width,
        maxHeight: height,
        zIndex: 10000,
      });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [portal, visible]);
  const popup = visible && (
    <div
      ref={popupRef}
      style={portal ? { ...position, visibility: position ? "visible" : "hidden" } : undefined}
      className={`${portal ? "fixed" : "absolute mt-1"} z-50 max-h-64 w-full ${fixedFooter ? "flex flex-col overflow-hidden" : "overflow-y-auto"} rounded-xl border border-border bg-card ${fixedFooter ? "p-0" : "p-1"} shadow-lg`}
      onMouseDown={(event) => event.preventDefault()}
    >
      <div
        id={id}
        role="listbox"
        aria-label={`Resultados de ${label}`}
        className={
          fixedFooter ? "catalog-options-scroll min-h-0 max-h-52 overflow-y-auto p-1" : undefined
        }
      >
        {loading ? (
          <p role="status" className="p-3 text-sm">
            Carregando...
          </p>
        ) : error ? (
          <p role="alert" className="p-3 text-sm text-destructive">
            {error}
          </p>
        ) : !options.length ? (
          <p role="status" className="p-3 text-sm">
            Nenhum resultado encontrado.
          </p>
        ) : (
          options.map((row, index) => (
            <button
              type="button"
              role="option"
              id={`${id}-${index}`}
              aria-selected={row.id === value}
              key={row.id}
              className={`block w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-surface-2 ${highlight === index ? "bg-surface-2" : ""}`}
              onMouseEnter={() => setHighlight(index)}
              onClick={() => choose(row)}
            >
              {renderOption ? renderOption(row) : row.name}
            </button>
          ))
        )}
      </div>
      {footer ? (
        <div
          className={fixedFooter ? "shrink-0 bg-control" : undefined}
          onClick={
            closeOnFooterClick
              ? () => {
                  setOpen(false);
                  onQuery("");
                }
              : undefined
          }
        >
          {footer}
        </div>
      ) : null}
    </div>
  );
  return (
    <div ref={anchor} className="relative min-w-0">
      {leading && (
        <span
          aria-hidden
          className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2"
        >
          {leading}
        </span>
      )}
      <Input
        role="combobox"
        aria-label={label}
        aria-autocomplete="list"
        aria-expanded={visible}
        aria-controls={id}
        aria-activedescendant={visible && options[highlight] ? `${id}-${highlight}` : undefined}
        aria-invalid={invalid || undefined}
        required={required}
        disabled={disabled}
        autoComplete="off"
        className={`pr-9 ${leading ? "pl-10" : ""} ${className}`}
        placeholder={placeholder}
        value={visible ? query : !value && emptyLabel ? emptyLabel : selected}
        onFocus={() => {
          setOpen(true);
          setHighlight(0);
        }}
        onClick={() => setOpen(true)}
        onBlur={() => {
          setOpen(false);
          onQuery("");
        }}
        onChange={(event) => {
          setOpen(true);
          onQuery(event.target.value);
          if (value) onChange("");
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            setOpen(false);
            onQuery("");
          }
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setOpen(true);
            setHighlight((n) => (visible ? Math.min(n + 1, Math.max(0, options.length - 1)) : 0));
          }
          if (event.key === "ArrowUp") {
            event.preventDefault();
            setOpen(true);
            setHighlight((n) => Math.max(0, n - 1));
          }
          if (event.key === "Enter" && visible) {
            event.preventDefault();
            if (!loading && !error && options[highlight]) choose(options[highlight]);
          }
        }}
      />
      <button
        type="button"
        tabIndex={-1}
        disabled={disabled}
        aria-label={`${visible ? "Fechar" : "Abrir"} lista de ${label}`}
        aria-expanded={visible}
        aria-controls={id}
        className="absolute right-0 top-0 flex h-full w-9 items-center justify-center rounded-r-md text-muted-foreground"
        onPointerDown={(event) => event.preventDefault()}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          anchor.current?.querySelector("input")?.focus({ preventScroll: true });
          setOpen(!visible);
          if (visible) onQuery("");
        }}
      >
        <ChevronDown aria-hidden className={`h-4 w-4 ${visible ? "rotate-180" : ""}`} />
      </button>
      {popup &&
        (portal && typeof document !== "undefined" ? createPortal(popup, document.body) : popup)}
    </div>
  );
}
