import { matchesSearch as searchTextMatches } from "@/lib/search-text";
import * as React from "react";
import {
  Package,
  MessageCircle,
  Users,
  Layers3,
  KeyRound,
  TicketCheck,
  CalendarDays,
  Megaphone,
  FileText,
  Building2,
  Heart,
  Stethoscope,
  Monitor,
  Mail,
  Settings,
  ShieldCheck,
  ChartColumn,
  Handshake,
  Bell,
  Folder,
  Lock,
  User,
  Phone,
} from "lucide-react";
import { Modal } from "./modal";
import { Button, SearchInput } from "./ui-kit";
import { SearchableSelect } from "./searchable-select";
import {
  canonicalCatalogIconName,
  catalogIconLabel,
  filterLucideCatalog,
  lucideCatalog,
  lucideCategoryLabels,
  lucideCatalogCategories,
  normalizeIconSearch,
  type CatalogIconEntry,
} from "@/lib/lucide-catalog";
const legacyIcons: Record<string, React.ComponentType<{ className?: string }>> = {
  Package,
  MessageCircle,
  Users,
  Layers: Layers3,
  Layers3,
  KeyRound,
  TicketCheck,
  CalendarDays,
  Megaphone,
  FileText,
  Building2,
  Heart,
  Stethoscope,
  Monitor,
  Mail,
  Settings,
  ShieldCheck,
  ChartColumn,
  Handshake,
  Bell,
  Folder,
  Lock,
  User,
  Phone,
};
const deferredIcons = new Map<
  string,
  React.LazyExoticComponent<React.ComponentType<{ className?: string }>>
>();
function deferredIcon(name: string) {
  let Icon = deferredIcons.get(name);
  if (!Icon) {
    Icon = React.lazy(() =>
      import("@/lib/lucide-catalog-icons").then((module) => ({
        default: module.catalogIcons[name as keyof typeof module.catalogIcons],
      })),
    );
    deferredIcons.set(name, Icon);
  }
  return Icon;
}
export function CatalogIcon({ name, className = "h-5 w-5" }: { name: string; className?: string }) {
  const canonical = canonicalCatalogIconName(name) ?? "Package";
  const Icon = legacyIcons[name] ?? legacyIcons[canonical] ?? deferredIcon(canonical);
  return (
    <React.Suspense
      fallback={
        <span
          aria-hidden="true"
          className={`inline-block animate-pulse rounded bg-muted ${className}`}
        />
      }
    >
      <Icon className={className} />
    </React.Suspense>
  );
}

function IconGrid({
  entries,
  selected,
  onSelect,
}: {
  entries: readonly CatalogIconEntry[];
  selected: string;
  onSelect: (name: string) => void;
}) {
  const viewport = React.useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = React.useState(0);
  const [desktop, setDesktop] = React.useState(
    () => typeof window !== "undefined" && window.innerWidth >= 768,
  );
  React.useEffect(() => {
    const resize = () => setDesktop(window.innerWidth >= 768);
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  React.useLayoutEffect(() => {
    if (viewport.current) viewport.current.scrollTop = 0;
    setScrollTop(0);
  }, [entries]);
  const columns = desktop ? 8 : 7,
    rowHeight = desktop ? 44 : 40;
  const rowCount = Math.ceil(entries.length / columns);
  const firstRow = Math.max(0, Math.floor(scrollTop / rowHeight) - 2);
  const lastRow = Math.min(rowCount, Math.ceil((scrollTop + 320) / rowHeight) + 2);
  const visible = entries.slice(firstRow * columns, lastRow * columns);
  const canonical = canonicalCatalogIconName(selected);
  return (
    <div
      ref={viewport}
      role="group"
      tabIndex={0}
      aria-label="Catálogo de ícones Lucide"
      className="max-h-[45vh] overflow-y-auto overscroll-contain rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      style={{ height: Math.min(rowCount * rowHeight, 320) }}
      onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
    >
      <div className="relative" style={{ height: rowCount * rowHeight }}>
        <div
          className="absolute inset-x-0 grid grid-cols-7 gap-1 md:grid-cols-8"
          style={{ top: firstRow * rowHeight }}
        >
          {visible.map((entry) => (
            <button
              key={entry.name}
              type="button"
              aria-label={entry.label}
              aria-pressed={entry.name === canonical}
              title={`${entry.label}${entry.label === entry.name ? "" : ` (${entry.name})`}`}
              className={`flex h-9 min-w-0 items-center justify-center rounded-lg border bg-surface-1 transition-colors hover:border-primary/40 hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-10 ${entry.name === canonical ? "border-primary bg-primary/10 text-primary" : "border-border text-foreground"}`}
              onClick={() => onSelect(entry.name)}
            >
              <CatalogIcon name={entry.name} className="h-5 w-5" />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function CatalogIconPicker({
  value,
  onChange,
  compact = false,
  label = "Alterar ícone",
  preview = false,
}: {
  value: string;
  onChange: (value: string) => void;
  compact?: boolean;
  label?: string;
  preview?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const [search, setSearch] = React.useState("");
  const [category, setCategory] = React.useState("");
  const [categorySearch, setCategorySearch] = React.useState("");
  const [selected, setSelected] = React.useState(value);
  const filtered = React.useMemo(() => filterLucideCatalog(search, category), [search, category]);
  const openPicker = () => {
    setSelected(value);
    setSearch("");
    setCategory("");
    setCategorySearch("");
    setOpen(true);
  };
  const categoryOptions = React.useMemo(
    () =>
      [{ id: "", name: "Todas as categorias" }, ...lucideCatalogCategories].filter(
        (item) =>
          searchTextMatches(normalizeIconSearch(item.name), normalizeIconSearch(categorySearch)) ||
          searchTextMatches(normalizeIconSearch(item.id), normalizeIconSearch(categorySearch)),
      ),
    [categorySearch],
  );
  return (
    <>
      {preview ? (
        <button
          data-product-icon-preview
          type="button"
          aria-label="Selecionar ícone do produto"
          title={label}
          onClick={openPicker}
          className="flex h-[52px] w-[52px] shrink-0 flex-col overflow-hidden rounded-xl border border-border bg-surface-1 text-foreground transition hover:border-primary/40 hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="flex min-h-0 flex-1 items-center justify-center p-2">
            <CatalogIcon name={value} className="h-8 w-8 md:h-12 md:w-12" />
          </span>
          <span
            data-product-icon-change-label
            className="hidden w-full shrink-0 border-t border-border px-1 py-2 text-center text-[10px] font-medium md:block"
          >
            {label}
          </span>
        </button>
      ) : (
        <Button variant="secondary" size="sm" aria-label={label} title={label} onClick={openPicker}>
          <CatalogIcon name={value} />
          {!compact && <span>{label}</span>}
        </Button>
      )}
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Escolher ícone"
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                onChange(selected);
                setOpen(false);
              }}
            >
              Selecionar
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <SearchInput
            ariaLabel="Buscar ícones"
            placeholder="Buscar ícones em português ou inglês..."
            value={search}
            onChange={setSearch}
          />
          <SearchableSelect
            label="Categoria dos ícones"
            value={category}
            selectedName={category ? lucideCategoryLabels[category] : "Todas as categorias"}
            query={categorySearch}
            onQuery={setCategorySearch}
            onChange={setCategory}
            options={categoryOptions}
            placeholder="Pesquisar categoria..."
            emptyLabel="Todas as categorias"
            portal
          />
          <p role="status" className="text-xs text-muted-foreground">
            {filtered.length} de {lucideCatalog.length} ícones · Lucide
          </p>
          {filtered.length ? (
            <IconGrid entries={filtered} selected={selected} onSelect={setSelected} />
          ) : (
            <p className="py-4 text-center text-sm text-muted-foreground">
              Nenhum ícone encontrado.
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            Selecionado: <strong className="text-foreground">{catalogIconLabel(selected)}</strong>
          </p>
        </div>
      </Modal>
    </>
  );
}
