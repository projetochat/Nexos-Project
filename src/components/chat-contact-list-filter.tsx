import { matchesSearch as searchTextMatches } from "@/lib/search-text";
import * as React from "react";
import { SearchableSelect } from "./searchable-select";
import type { ChatContactFilterField } from "@/lib/chat-filter-configuration";
export function ContactListFilter({
  field,
  value,
  onChange,
}: {
  field: ChatContactFilterField;
  value: string;
  onChange: (value: string) => void;
}) {
  const [query, setQuery] = React.useState("");
  const label =
    (
      {
        contactDepartment: "Departamento do Contato",
        customerDepartment: "Departamento do Contato",
        customerBranch: "Filial do Contato",
        contactProfile: "Perfil do Contato",
      } as Record<string, string>
    )[field.id] ??
    field.label
      .replace(/\s*\(adicional\)\s*$/i, "")
      .toLocaleLowerCase("pt-BR")
      .replace(/^./, (value) => value.toLocaleUpperCase("pt-BR"));
  const options = [
    { id: "", name: "Todos" },
    ...field.options.map((option) => ({ id: option.value, name: option.label })),
  ].filter((option) =>
    searchTextMatches(option.name.toLocaleLowerCase("pt-BR"), query.toLocaleLowerCase("pt-BR")),
  );
  return (
    <div className="min-w-0 space-y-1">
      <p className="text-xs text-muted-foreground">{label}</p>
      <SearchableSelect
        portal
        label={label}
        value={value}
        selectedName={
          value ? field.options.find((option) => option.value === value)?.label : "Todos"
        }
        options={options}
        query={query}
        onQuery={setQuery}
        onChange={onChange}
        placeholder="Todos"
      />
    </div>
  );
}
