import { matchesSearch as searchTextMatches } from "@/lib/search-text";
import * as React from "react";
import { SearchableSelect } from "./searchable-select";
/** Local customer catalogs share one searchable control; callers retain tenant-scoped options. */
export function CustomerSearchSelect({
  value,
  onChange,
  options,
  required = false,
  disabled = false,
  allLabel,
}: {
  value: string;
  onChange: (id: string) => void;
  options: Array<{ id: string; name: string }>;
  required?: boolean;
  disabled?: boolean;
  allLabel?: string;
}) {
  const [query, setQuery] = React.useState("");
  const root = React.useRef<HTMLDivElement>(null);
  const normalize = (text: string) =>
    text
      .normalize("NFD")
      .replace(/\p{Diacritic}/gu, "")
      .toLocaleLowerCase("pt-BR");
  React.useEffect(() => {
    const input = root.current?.querySelector<HTMLInputElement>('[role="combobox"]');
    if (input) {
      input.setCustomValidity(required && !disabled && !value ? "Selecione um cliente." : "");
      input.toggleAttribute("data-required-selection-invalid", required && !disabled && !value);
      if (value || disabled || !required) input.removeAttribute("data-native-required-invalid");
    }
  }, [value, required, disabled, query]);
  const entries = options.filter((row) => searchTextMatches(normalize(row.name), normalize(query)));
  return (
    <div ref={root}>
      <SearchableSelect
        label="Cliente"
        value={value}
        onChange={(id) => {
          onChange(id);
          setQuery("");
        }}
        options={allLabel && !query ? [{ id: "", name: allLabel }, ...entries] : entries}
        selectedName={options.find((row) => row.id === value)?.name}
        query={query}
        onQuery={setQuery}
        required={required}
        disabled={disabled}
        placeholder={allLabel ?? "Buscar cliente..."}
        emptyLabel={allLabel}
      />
    </div>
  );
}
