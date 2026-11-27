import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Field, Button } from "@/components/trixus-library";
import { SearchableSelect } from "@/components/searchable-select";
import { telemetryLookup, type TelemetryLookupRow } from "./api";
import { useTelemetryAccess } from "./access";
export function TelemetryLookup({
  kind,
  label,
  value,
  onChange,
  disabled = false,
  required = false,
  invalid = false,
  integrationId,
  emptyLabel,
}: {
  kind: string;
  label: string;
  value: string;
  onChange: (id: string, row?: TelemetryLookupRow) => void;
  disabled?: boolean;
  required?: boolean;
  invalid?: boolean;
  integrationId?: string;
  singleSearch?: boolean;
  emptyLabel?: string;
}) {
  const access = useTelemetryAccess();
  const [search, setSearch] = React.useState(""),
    [page, setPage] = React.useState(1);
  const result = useQuery({
    queryKey: ["telemetry-lookup", access.key, kind, search, page, value, integrationId],
    queryFn: ({ signal }) =>
      telemetryLookup(kind, { search, page, selected: value || undefined, integrationId }, signal),
    enabled: access.allowed,
  });
  const items = [...(result.data?.items ?? [])];
  if (result.data?.selected && !items.some((row) => row.id === value))
    items.unshift(result.data.selected);
  return (
    <Field asLabel={false} label={label + (required ? " *" : "")}>
      <SearchableSelect
        key={`${access.key}:${kind}:${integrationId ?? ""}`}
        label={label}
        value={value}
        options={emptyLabel && !search ? [{ id: "", name: emptyLabel }, ...items] : items}
        emptyLabel={emptyLabel}
        query={search}
        onQuery={(query) => {
          setSearch(query);
          setPage(1);
        }}
        onChange={(id) =>
          onChange(
            id,
            items.find((row) => row.id === id),
          )
        }
        disabled={disabled}
        required={required}
        invalid={invalid}
        loading={result.isPending}
        error={result.isError ? "Não foi possível carregar as opções." : undefined}
        placeholder={disabled ? "" : `Buscar ${label.toLocaleLowerCase("pt-BR")}...`}
        footer={
          <>
            {result.isError && (
              <Button type="button" variant="ghost" size="sm" onClick={() => void result.refetch()}>
                Tentar novamente
              </Button>
            )}
            {result.data && result.data.total > 25 && (
              <div className="flex items-center justify-between border-t border-border pt-1 text-xs">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={page === 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  Anterior
                </Button>
                <span>Página {page}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={page * 25 >= result.data.total}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Próxima
                </Button>
              </div>
            )}
          </>
        }
      />
    </Field>
  );
}
