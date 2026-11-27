import { matchesSearch as searchTextMatches } from "@/lib/search-text";
import { FilterGrid } from "@/components/trixus-library";
import * as React from "react";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { Badge, Card, SearchInput, SectionHeader } from "@/components/trixus-library";
import { fmtDateTime } from "@/lib/format";
import { platformApi, type PlatformAuditLog } from "@/lib/trixus-api";

export const Route = createFileRoute("/admin/logs")({
  head: () => ({ meta: [{ title: "Trixus | App" }] }),
  beforeLoad: () => {
    throw redirect({ to: "/configuracoes/logs" });
  },
});

export function LogsSettingsContent() {
  const [q, setQ] = React.useState("");
  const [rows, setRows] = React.useState<PlatformAuditLog[]>([]);
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => {
    platformApi
      .auditLogs({ pageSize: 50 })
      .then((data) => setRows(data.items))
      .catch((err) => setError((err as Error).message));
  }, []);
  const filtered = rows.filter((row) =>
    searchTextMatches(
      `${row.action} ${row.targetType} ${row.tenant?.slug ?? ""}`.toLowerCase(),
      q.toLowerCase(),
    ),
  );
  return (
    <>
      <SectionHeader
        title="Logs administrativos"
        subtitle="Eventos persistidos pelo plano de controle. Health detalhado fica em Monitoramento."
      />
      <Card>
        <FilterGrid
          clearFilters={{ active: Boolean(q.trim()), onClear: () => setQ("") }}
          className="mb-3 flex max-w-[31.5rem] items-end gap-3"
        >
          <SearchInput
            value={q}
            onChange={setQ}
            placeholder="Buscar evento..."
            className="min-w-0 flex-1"
          />
        </FilterGrid>
        {error && <div className="mb-3 text-sm text-destructive">{error}</div>}
        <div className="font-mono text-xs">
          {filtered.map((row) => (
            <div key={row.id} className="flex items-center gap-3 border-b border-border/60 py-2">
              <span className="w-36 text-muted-foreground">
                {fmtDateTime(new Date(row.createdAt).getTime())}
              </span>
              <Badge tone="info">{row.action}</Badge>
              <span className="w-28 text-muted-foreground">{row.targetType}</span>
              <span className="min-w-0 flex-1 truncate">
                {row.tenant?.slug ?? row.targetId ?? row.id}
              </span>
            </div>
          ))}
        </div>
      </Card>
    </>
  );
}
