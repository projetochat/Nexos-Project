import { matchesSearch as searchTextMatches } from "@/lib/search-text";
import { FilterGrid } from "@/components/trixus-library";
import * as React from "react";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { ShieldAlert } from "lucide-react";
import { Avatar, Card, EmptyState, SearchInput, SectionHeader } from "@/components/trixus-library";
import { fmtDateTime } from "@/lib/format";
import { platformApi, type PlatformAuditLog } from "@/lib/trixus-api";

export const Route = createFileRoute("/admin/auditoria")({
  head: () => ({ meta: [{ title: "Trixus | App" }] }),
  beforeLoad: () => {
    throw redirect({ to: "/configuracoes/auditoria" });
  },
});

export function AuditoriaSettingsContent() {
  const [q, setQ] = React.useState("");
  const [rows, setRows] = React.useState<PlatformAuditLog[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    platformApi
      .auditLogs({ pageSize: 50 })
      .then((data) => setRows(data.items))
      .catch((err) => setError((err as Error).message))
      .finally(() => setLoading(false));
  }, []);

  const filtered = rows.filter((row) =>
    searchTextMatches(
      `${row.action} ${row.actor?.email ?? ""} ${row.tenant?.slug ?? ""}`.toLowerCase(),
      q.toLowerCase(),
    ),
  );

  return (
    <>
      <SectionHeader
        title="Auditoria"
        subtitle="Ações administrativas persistidas no backend. Não há endpoint de remoção."
        actions={
          <div className="inline-flex items-center gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-1.5 text-xs text-warning">
            <ShieldAlert className="h-3.5 w-3.5" />
            Imutável
          </div>
        }
      />
      <Card>
        <FilterGrid
          clearFilters={{ active: Boolean(q.trim()), onClear: () => setQ("") }}
          className="mb-3 flex max-w-[31.5rem] items-end gap-3"
        >
          <SearchInput
            value={q}
            onChange={setQ}
            placeholder="Ação, ator ou tenant..."
            className="min-w-0 flex-1"
          />
        </FilterGrid>
        {error && <div className="mb-3 text-sm text-destructive">{error}</div>}
      </Card>
      {loading ? (
        <Card>
          <p role="status">Carregando eventos...</p>
        </Card>
      ) : !error && !filtered.length ? (
        <EmptyState
          icon={<ShieldAlert className="h-5 w-5" />}
          title="Nenhum evento encontrado"
          description="Ajuste a busca para consultar as ações administrativas."
        />
      ) : filtered.length > 0 ? (
        <Card>
          <div className="divide-y divide-border">
            {filtered.map((row) => (
              <div key={row.id} className="flex items-center gap-3 py-3">
                <Avatar name={row.actor?.name ?? "Sistema"} size={30} />
                <div className="min-w-0 flex-1">
                  <div className="text-sm">
                    <span className="font-medium">{row.actor?.name ?? "Sistema"}</span>{" "}
                    <span className="text-muted-foreground">{row.action}</span>
                    {row.tenant && <span className="font-medium"> {row.tenant.slug}</span>}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {row.targetType} {row.targetId ? `· ${row.targetId}` : ""}
                  </div>
                </div>
                <div className="text-xs text-muted-foreground">
                  {fmtDateTime(new Date(row.createdAt).getTime())}
                </div>
              </div>
            ))}
          </div>
        </Card>
      ) : null}
    </>
  );
}
