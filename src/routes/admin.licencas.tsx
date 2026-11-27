import { loadPlatformPages } from "@/lib/load-platform-pages";
import { ColumnSortButton } from "@/components/trixus-library/column-sort";
import {
  columnSortAria,
  nextColumnSort,
  sortTableRecords,
  type ColumnSortState,
} from "@/components/trixus-library/column-sort-state";
import {
  DataTable,
  DataTableHead,
  DataTableRow,
  DataTableHeaderCell,
  DataTableBody,
  DataTableCell,
} from "@/components/trixus-library";
import * as React from "react";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { KeyRound } from "lucide-react";
import { Badge, Card, SectionHeader } from "@/components/trixus-library";
import { platformApi, type PlatformTenant } from "@/lib/trixus-api";
import { sortByOptionLabel } from "@/lib/sort-options";

export const Route = createFileRoute("/admin/licencas")({
  head: () => ({ meta: [{ title: "Trixus | App" }] }),
  beforeLoad: () => {
    throw redirect({ to: "/configuracoes/licencas" });
  },
});

export function LicencasSettingsContent() {
  const [rows, setRows] = React.useState<
    Array<
      Pick<
        PlatformTenant,
        "id" | "name" | "slug" | "status" | "subscriptionStatus" | "connections"
      > & { plan: { name: string } | null }
    >
  >([]);
  const [columnSort, setColumnSort] = React.useState<ColumnSortState>(null);
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => {
    loadPlatformPages((params) => platformApi.settingsLicenses(params))
      .then((data) => setRows(sortByOptionLabel(data, (tenant) => tenant.name)))
      .catch((err) => setError((err as Error).message));
  }, []);

  const ordered = sortTableRecords(rows, columnSort, (tenant, field) => {
    switch (field) {
      case "Tenant":
        return tenant.name;
      case "Plano":
        return tenant.plan?.name ?? "Sem plano";
      case "Assinatura":
        return tenant.subscriptionStatus ?? "Sem assinatura";
      case "Status":
        return tenant.status;
      case "Connections":
        return tenant.connections;
      default:
        return "";
    }
  });
  return (
    <>
      <SectionHeader
        title="Licenças"
        subtitle="Resumo real de plano, assinatura e uso por tenant. Chaves secretas não são exibidas."
      />
      <Card>
        {error && <div className="mb-3 text-sm text-destructive">{error}</div>}
        <div className="overflow-x-auto">
          <DataTable className="w-full table-fixed text-sm">
            <DataTableHead>
              <DataTableRow className="border-b border-border text-left text-xs font-medium uppercase tracking-widest text-muted-foreground">
                <DataTableHeaderCell
                  className="pb-2"
                  aria-sort={columnSortAria(columnSort, "Tenant")}
                >
                  <ColumnSortButton
                    label="Tenant"
                    direction={columnSort?.field === "Tenant" ? columnSort.direction : undefined}
                    onClick={() => setColumnSort((previous) => nextColumnSort(previous, "Tenant"))}
                  />
                </DataTableHeaderCell>
                <DataTableHeaderCell
                  className="pb-2"
                  aria-sort={columnSortAria(columnSort, "Plano")}
                >
                  <ColumnSortButton
                    label="Plano"
                    direction={columnSort?.field === "Plano" ? columnSort.direction : undefined}
                    onClick={() => setColumnSort((previous) => nextColumnSort(previous, "Plano"))}
                  />
                </DataTableHeaderCell>
                <DataTableHeaderCell
                  className="pb-2"
                  aria-sort={columnSortAria(columnSort, "Assinatura")}
                >
                  <ColumnSortButton
                    label="Assinatura"
                    direction={
                      columnSort?.field === "Assinatura" ? columnSort.direction : undefined
                    }
                    onClick={() =>
                      setColumnSort((previous) => nextColumnSort(previous, "Assinatura"))
                    }
                  />
                </DataTableHeaderCell>
                <DataTableHeaderCell
                  className="pb-2"
                  aria-sort={columnSortAria(columnSort, "Status")}
                >
                  <ColumnSortButton
                    label="Status"
                    direction={columnSort?.field === "Status" ? columnSort.direction : undefined}
                    onClick={() => setColumnSort((previous) => nextColumnSort(previous, "Status"))}
                  />
                </DataTableHeaderCell>
                <DataTableHeaderCell
                  className="pb-2"
                  aria-sort={columnSortAria(columnSort, "Connections")}
                >
                  <ColumnSortButton
                    label="Connections"
                    direction={
                      columnSort?.field === "Connections" ? columnSort.direction : undefined
                    }
                    onClick={() =>
                      setColumnSort((previous) => nextColumnSort(previous, "Connections"))
                    }
                  />
                </DataTableHeaderCell>
              </DataTableRow>
            </DataTableHead>
            <DataTableBody>
              {ordered.map((tenant) => (
                <DataTableRow
                  key={tenant.id}
                  className="border-b border-border/60 hover:bg-surface-1"
                >
                  <DataTableCell className="py-3">
                    <span className="inline-flex items-center gap-2 font-medium">
                      <KeyRound className="h-3.5 w-3.5 text-muted-foreground" /> {tenant.name}
                    </span>
                    <div className="text-xs text-muted-foreground">{tenant.slug}</div>
                  </DataTableCell>
                  <DataTableCell className="py-3">{tenant.plan?.name ?? "Sem plano"}</DataTableCell>
                  <DataTableCell className="py-3">
                    {tenant.subscriptionStatus ?? "Sem assinatura"}
                  </DataTableCell>
                  <DataTableCell className="py-3">
                    <Badge tone={tenant.status === "ACTIVE" ? "success" : "warning"}>
                      {tenant.status}
                    </Badge>
                  </DataTableCell>
                  <DataTableCell className="py-3 font-mono text-xs">
                    {tenant.connections}
                  </DataTableCell>
                </DataTableRow>
              ))}
            </DataTableBody>
          </DataTable>
        </div>
      </Card>
    </>
  );
}
