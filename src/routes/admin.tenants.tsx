import { NumberInput, EmailInput } from "@/components/trixus-library/typed-inputs";
import { RecordActionGroup } from "@/components/trixus-library/record-action-group";
import { loadPlatformPages } from "@/lib/load-platform-pages";
import { ColumnSortButton } from "@/components/trixus-library/column-sort";
import {
  columnSortAria,
  nextColumnSort,
  sortTableRecords,
  type ColumnSortState,
} from "@/components/trixus-library/column-sort-state";
import { RecordCard } from "@/components/trixus-library";
import { PresentationToggleButton } from "@/components/trixus-library";
import {
  DataTable,
  DataTableHead,
  DataTableRow,
  DataTableHeaderCell,
  DataTableBody,
  DataTableCell,
} from "@/components/trixus-library";
import { RecordActionsHeader } from "@/components/trixus-library";
import { recordCountLabel } from "@/lib/record-count-label";
import { FilterGrid } from "@/components/trixus-library";
import { ExportExcelButton } from "@/components/trixus-library";
import { registrationSaveLabel } from "@/lib/registration-button";
import { useQuery } from "@tanstack/react-query";
import { usePresentedSession } from "@/lib/unified-session-runtime";
import { controlApi } from "@/modules/control/api";
import { TenantPolicyManager } from "@/modules/control/tenant-policy-manager";
import { redirect as rootScreenRedirect } from "@tanstack/react-router";
import { CentralAction } from "@/components/central-action";
import * as React from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Eye,
  EyeOff,
  KeyRound,
  LayoutGrid,
  List,
  Lock,
  LockOpen,
  MoreVertical,
  Settings2,
} from "lucide-react";
import { toast } from "sonner";
import { AdminContainer } from "@/components/admin-shell";
import { GridPaginationFooter } from "@/components/trixus-library";
import { ClearFiltersButton } from "@/components/trixus-library";
import { Modal } from "@/components/trixus-library";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  SearchInput,
  SectionHeader,
  Select,
} from "@/components/trixus-library";
import { fmtDate } from "@/lib/format";
import { Switch } from "@/components/ui/switch";
import { useIsMobile } from "@/hooks/use-mobile";
import { requiredFieldClassName, showRequiredFieldsToast } from "@/lib/required-fields";
import {
  platformApi,
  type PlatformPlan,
  type PlatformTenant,
  type PlatformTenantConfiguration,
} from "@/lib/trixus-api";

export const Route = createFileRoute("/admin/tenants")({
  beforeLoad: ({ location }) => {
    throw rootScreenRedirect({
      href:
        "/assinaturas/tenants" +
        location.pathname.slice("/admin/tenants".length) +
        location.searchStr,
      replace: true,
    });
  },
  head: () => ({ meta: [{ title: "Trixus | App" }] }),
  component: TenantsAdmin,
});

type TenantListRow = PlatformTenant & {
  client?: {
    id: string;
    name: string;
    responsibleName?: string | null;
    responsibleEmail?: string | null;
  } | null;
  platformClient?: {
    id: string;
    name: string;
    responsibleName?: string | null;
    responsibleEmail?: string | null;
  } | null;
  campaigns?: number;
  maxCampaigns?: number | null;
  plan: (PlatformTenant["plan"] & { limits?: Record<string, number> }) | null;
};

export function TenantsAdmin() {
  const isMobile = useIsMobile();
  const [viewMode, setViewMode] = React.useState<"cards" | "list">("list");
  const viewModeTouched = React.useRef(false);
  const [columnSort, setColumnSort] = React.useState<ColumnSortState>(null);
  const [q, setQ] = React.useState("");
  const [status, setStatus] = React.useState("");
  const [planId, setPlanId] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(25);
  const [data, setData] = React.useState({
    items: [] as PlatformTenant[],
    total: 0,
    totalPages: 1,
  });
  const [plans, setPlans] = React.useState<PlatformPlan[]>([]);
  const [error, setError] = React.useState<string | null>(null);
  const [exportLoads, setExportLoads] = React.useState(0);
  const [hasLoaded, setHasLoaded] = React.useState(false);
  const exportLoadVersion = React.useRef(0);
  const [selectedTenant, setSelectedTenant] = React.useState<TenantListRow | null>(null);
  const [credentialTenant, setCredentialTenant] = React.useState<TenantListRow | null>(null);
  const [configurationTenant, setConfigurationTenant] = React.useState<TenantListRow | null>(null);

  React.useEffect(() => {
    if (isMobile) {
      setViewMode("cards");
      return;
    }
    if (!viewModeTouched.current) setViewMode("list");
  }, [isMobile]);

  const load = React.useCallback(() => {
    setExportLoads((n) => n + 1);
    const version = ++exportLoadVersion.current;
    return Promise.all([
      loadPlatformPages((params) =>
        platformApi.tenants({
          q: q || undefined,
          status: status || undefined,
          planId: planId || undefined,
          ...params,
        }),
      ),
      platformApi.plans({ pageSize: 100 }),
    ])
      .then(([tenants, planList]) => {
        if (version !== exportLoadVersion.current) return;
        setData({ items: tenants, total: tenants.length, totalPages: 1 });
        setPlans(planList.items);
        setError(null);
      })
      .catch((reason) => {
        if (version === exportLoadVersion.current) setError((reason as Error).message);
      })
      .finally(() => {
        setHasLoaded(true);
        setExportLoads((n) => Math.max(0, n - 1));
      });
  }, [planId, q, status]);

  React.useEffect(() => void load(), [load]);
  React.useEffect(() => setPage(1), [pageSize, planId, q, status]);
  const ordered = sortTableRecords(data.items as TenantListRow[], columnSort, (tenant, field) => {
    const client = tenant.client ?? tenant.platformClient;
    switch (field) {
      case "Cliente":
        return client?.name ?? tenant.name;
      case "Responsável":
        return tenant.responsibleName ?? client?.responsibleName ?? "Não informado";
      case "Tenant":
        return tenant.slug;
      case "Plano":
        return tenant.plan?.name ?? "Sem plano";
      case "Instâncias":
        return tenant.maxConnections ?? tenant.connections;
      case "Usuários":
        return tenant.maxUsers ?? tenant.activeUsers;
      case "Campanhas":
        return tenant.maxCampaigns ?? tenant.plan?.limits?.campaigns ?? tenant.campaigns ?? 0;
      case "Dt./Hora":
        return Date.parse(tenant.createdAt);
      case "Status":
        return tenant.status;
      default:
        return "";
    }
  });
  const totalPages = Math.max(1, Math.ceil(data.total / pageSize));
  const pageSafe = Math.min(page, totalPages);
  const visibleRows = ordered.slice((pageSafe - 1) * pageSize, pageSafe * pageSize);
  const hasActiveFilters = Boolean(q || status || planId);

  function clearFilters() {
    setQ("");
    setStatus("");
    setPlanId("");
    setPage(1);
  }

  const paginationFooter = (
    <GridPaginationFooter
      visible={visibleRows.length}
      total={data.total}
      page={pageSafe}
      totalPages={totalPages}
      pageSize={pageSize}
      onPage={(nextPage) => setPage(nextPage)}
      onPageSize={(nextPageSize) => setPageSize(nextPageSize)}
      ariaLabelPrefix="tenants"
    />
  );

  return (
    <AdminContainer>
      <SectionHeader title="Tenants" subtitle={recordCountLabel(data.total)} />
      <Card className="mb-3">
        <FilterGrid
          className={`grid grid-cols-2 gap-3 md:grid-cols-2 ${
            hasActiveFilters ? "xl:grid-cols-[repeat(6,minmax(0,1fr))_auto]" : "xl:grid-cols-6"
          }`}
          data-platform-filter-grid
        >
          <div className="col-span-2 min-w-0 md:col-span-1 xl:col-span-4">
            <Field label="Busca">
              <SearchInput
                value={q}
                onChange={setQ}
                placeholder="Buscar por nome, cliente ou responsável..."
              />
            </Field>
          </div>
          <div className="min-w-0">
            <Field label="Plano">
              <Select value={planId} onChange={(event) => setPlanId(event.target.value)}>
                <option value="">Todos</option>
                {plans.map((plan) => (
                  <option key={plan.id} value={plan.id}>
                    {plan.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="min-w-0">
            <Field label="Status">
              <Select value={status} onChange={(event) => setStatus(event.target.value)}>
                <option value="">Todos</option>
                <option value="ACTIVE">Ativo</option>
                <option value="TRIAL">Em configuração</option>
                <option value="SUSPENDED">Suspenso</option>
                <option value="TERMINATED">Cancelado</option>
              </Select>
            </Field>
          </div>
          {hasActiveFilters && (
            <div className="col-span-2 flex justify-end md:col-span-1 md:items-end">
              <ClearFiltersButton onClick={clearFilters} />
            </div>
          )}
        </FilterGrid>
      </Card>
      <div
        data-listing-toolbar
        className="mb-3 hidden justify-end gap-1 md:flex"
        aria-label="Visualização das tenants"
      >
        <ExportExcelButton
          fileName="tenants"
          headers={[
            "Cliente",
            "Responsável",
            "E-mail",
            "Tenant",
            "Plano",
            "Instâncias",
            "Usuários",
            "Situação",
          ]}
          rows={visibleRows.map((row) => [
            row.client?.name ?? row.platformClient?.name ?? row.name,
            row.responsibleName ??
              row.client?.responsibleName ??
              row.platformClient?.responsibleName,
            row.responsibleEmail ??
              row.client?.responsibleEmail ??
              row.platformClient?.responsibleEmail,
            row.slug,
            row.plan?.name ?? "Sem plano",
            row.maxConnections ?? row.connections,
            row.maxUsers ?? row.activeUsers,
            row.status,
          ])}
          disabled={exportLoads > 0 || Boolean(error)}
        />
        <PresentationToggleButton
          mode="cards"
          data-presentation-toggle
          type="button"
          variant={viewMode === "cards" ? "primary" : "secondary"}
          size="icon"
          aria-label="Visualizar tenants em cards"
          aria-pressed={viewMode === "cards"}
          onClick={() => {
            viewModeTouched.current = true;
            setViewMode("cards");
          }}
        />
        <PresentationToggleButton
          mode="list"
          data-presentation-toggle
          type="button"
          variant={viewMode === "list" ? "primary" : "secondary"}
          size="icon"
          aria-label="Visualizar tenants em lista"
          aria-pressed={viewMode === "list"}
          onClick={() => {
            viewModeTouched.current = true;
            setViewMode("list");
          }}
        />
      </div>
      {error && <div className="mb-3 text-sm text-destructive">{error}</div>}
      {!data.items.length ? (
        !hasLoaded || exportLoads > 0 ? (
          <Card>
            <p role="status">Carregando registros...</p>
          </Card>
        ) : !error ? (
          <EmptyState
            icon={<Settings2 className="h-5 w-5" />}
            title="Nenhum tenant encontrado"
            description="Ajuste os filtros para consultar as tenants."
          />
        ) : null
      ) : (
        <>
          <div
            data-platform-card-shell
            className={viewMode === "cards" ? "!mt-3 md:!mt-0 space-y-3" : "hidden"}
          >
            <div
              data-platform-mobile-list
              className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3"
            >
              {visibleRows.map((tenant) => {
                const client = tenant.client ?? tenant.platformClient;
                const campaigns =
                  tenant.maxCampaigns ?? tenant.plan?.limits?.campaigns ?? tenant.campaigns ?? 0;
                return (
                  <RecordCard
                    as="article"
                    key={tenant.id}
                    className="rounded-xl border border-border p-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h2 className="truncate font-semibold">{client?.name ?? tenant.name}</h2>
                        <p className="mt-0.5 truncate text-xs text-muted-foreground">
                          {tenant.slug}
                        </p>
                      </div>
                      <TenantStatus value={tenant.status} />
                    </div>
                    <dl className="mt-3 grid gap-2 border-y border-border/70 py-3 text-sm">
                      <MobileTenantDetail
                        label="Responsável"
                        value={tenant.responsibleName ?? client?.responsibleName ?? "Não informado"}
                      />
                      <MobileTenantDetail
                        label="E-mail"
                        value={
                          tenant.responsibleEmail ?? client?.responsibleEmail ?? "Não informado"
                        }
                      />
                      <MobileTenantDetail label="Plano" value={tenant.plan?.name ?? "Sem plano"} />
                      <div className="mt-1 grid grid-cols-3 gap-2 border-t border-border/70 pt-3 text-center">
                        <MobileTenantMetric
                          label="Instâncias"
                          value={tenant.maxConnections ?? tenant.connections}
                        />
                        <MobileTenantMetric
                          label="Usuários"
                          value={tenant.maxUsers ?? tenant.activeUsers}
                        />
                        <MobileTenantMetric label="Campanhas" value={campaigns} />
                      </div>
                    </dl>
                    <div className="mt-3 flex items-center justify-between gap-3">
                      <span className="text-xs text-muted-foreground">
                        Criada em {formatTenantTableDate(tenant.createdAt)}
                      </span>
                      <TenantCardActions
                        tenant={tenant}
                        onView={() => setSelectedTenant(tenant)}
                        onCredentials={() => setCredentialTenant(tenant)}
                        onConfiguration={() => setConfigurationTenant(tenant)}
                      />
                    </div>
                  </RecordCard>
                );
              })}
            </div>
            <div
              className="overflow-hidden rounded-xl border border-border"
              data-platform-card-pagination
            >
              {paginationFooter}
            </div>
          </div>
          <Card padding={false} className={viewMode === "list" ? "overflow-hidden p-0" : "hidden"}>
            <div data-platform-desktop-table className="overflow-x-auto">
              <DataTable className="w-full min-w-[1160px] text-sm">
                <DataTableHead className="border-b border-border bg-surface-2 text-left text-xs uppercase tracking-widest text-muted-foreground [&_th]:px-3 [&_th]:py-3 [&_th]:font-medium">
                  <DataTableRow>
                    <DataTableHeaderCell
                      className="!px-4 py-3 font-medium"
                      aria-sort={columnSortAria(columnSort, "Cliente")}
                    >
                      <ColumnSortButton
                        label="Cliente"
                        direction={
                          columnSort?.field === "Cliente" ? columnSort.direction : undefined
                        }
                        onClick={() => {
                          setColumnSort((previous) => nextColumnSort(previous, "Cliente"));
                          setPage(1);
                        }}
                      />
                    </DataTableHeaderCell>
                    <DataTableHeaderCell
                      className="px-3 py-3 font-medium"
                      aria-sort={columnSortAria(columnSort, "Responsável")}
                    >
                      <ColumnSortButton
                        label="Responsável"
                        direction={
                          columnSort?.field === "Responsável" ? columnSort.direction : undefined
                        }
                        onClick={() => {
                          setColumnSort((previous) => nextColumnSort(previous, "Responsável"));
                          setPage(1);
                        }}
                      />
                    </DataTableHeaderCell>
                    <DataTableHeaderCell
                      className="px-3 py-3 font-medium"
                      aria-sort={columnSortAria(columnSort, "Tenant")}
                    >
                      <ColumnSortButton
                        label="Tenant"
                        direction={
                          columnSort?.field === "Tenant" ? columnSort.direction : undefined
                        }
                        onClick={() => {
                          setColumnSort((previous) => nextColumnSort(previous, "Tenant"));
                          setPage(1);
                        }}
                      />
                    </DataTableHeaderCell>
                    <DataTableHeaderCell
                      className="px-3 py-3 font-medium"
                      aria-sort={columnSortAria(columnSort, "Plano")}
                    >
                      <ColumnSortButton
                        label="Plano"
                        direction={columnSort?.field === "Plano" ? columnSort.direction : undefined}
                        onClick={() => {
                          setColumnSort((previous) => nextColumnSort(previous, "Plano"));
                          setPage(1);
                        }}
                      />
                    </DataTableHeaderCell>
                    <DataTableHeaderCell
                      className="px-3 py-3 text-center font-medium"
                      aria-sort={columnSortAria(columnSort, "Instâncias")}
                    >
                      <ColumnSortButton
                        label="Instâncias"
                        direction={
                          columnSort?.field === "Instâncias" ? columnSort.direction : undefined
                        }
                        onClick={() => {
                          setColumnSort((previous) => nextColumnSort(previous, "Instâncias"));
                          setPage(1);
                        }}
                      />
                    </DataTableHeaderCell>
                    <DataTableHeaderCell
                      className="px-3 py-3 text-center font-medium"
                      aria-sort={columnSortAria(columnSort, "Usuários")}
                    >
                      <ColumnSortButton
                        label="Usuários"
                        direction={
                          columnSort?.field === "Usuários" ? columnSort.direction : undefined
                        }
                        onClick={() => {
                          setColumnSort((previous) => nextColumnSort(previous, "Usuários"));
                          setPage(1);
                        }}
                      />
                    </DataTableHeaderCell>
                    <DataTableHeaderCell
                      className="px-3 py-3 text-center font-medium"
                      aria-sort={columnSortAria(columnSort, "Campanhas")}
                    >
                      <ColumnSortButton
                        label="Campanhas"
                        direction={
                          columnSort?.field === "Campanhas" ? columnSort.direction : undefined
                        }
                        onClick={() => {
                          setColumnSort((previous) => nextColumnSort(previous, "Campanhas"));
                          setPage(1);
                        }}
                      />
                    </DataTableHeaderCell>
                    <DataTableHeaderCell
                      className="px-3 py-3 text-center font-medium"
                      aria-sort={columnSortAria(columnSort, "Dt./Hora")}
                    >
                      <ColumnSortButton
                        label="Dt./Hora"
                        direction={
                          columnSort?.field === "Dt./Hora" ? columnSort.direction : undefined
                        }
                        onClick={() => {
                          setColumnSort((previous) => nextColumnSort(previous, "Dt./Hora"));
                          setPage(1);
                        }}
                      />
                    </DataTableHeaderCell>
                    <DataTableHeaderCell aria-sort={columnSortAria(columnSort, "Status")}>
                      <ColumnSortButton
                        label="Status"
                        direction={
                          columnSort?.field === "Status" ? columnSort.direction : undefined
                        }
                        onClick={() => {
                          setColumnSort((previous) => nextColumnSort(previous, "Status"));
                          setPage(1);
                        }}
                      />
                    </DataTableHeaderCell>
                    <RecordActionsHeader className="px-4 py-3 text-center font-medium">
                      Ações
                    </RecordActionsHeader>
                  </DataTableRow>
                </DataTableHead>
                <DataTableBody className="divide-y divide-border [&_td]:px-3 [&_td]:py-3">
                  {visibleRows.map((tenant) => {
                    const client = tenant.client ?? tenant.platformClient;
                    const campaigns =
                      tenant.maxCampaigns ??
                      tenant.plan?.limits?.campaigns ??
                      tenant.campaigns ??
                      0;
                    return (
                      <DataTableRow key={tenant.id} className="transition hover:bg-surface-1">
                        <DataTableCell className="!px-4 py-3 font-medium">
                          {client?.name ?? tenant.name}
                        </DataTableCell>
                        <DataTableCell className="px-3 py-3">
                          <div className="font-medium">
                            {tenant.responsibleName ?? client?.responsibleName ?? "Não informado"}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {tenant.responsibleEmail ?? client?.responsibleEmail ?? "Não informado"}
                          </div>
                        </DataTableCell>
                        <DataTableCell className="font-medium">{tenant.slug}</DataTableCell>
                        <DataTableCell className="px-3 py-3">
                          {tenant.plan?.name ?? "Sem plano"}
                        </DataTableCell>
                        <DataTableCell className="px-3 py-3 text-center">
                          {tenant.maxConnections ?? tenant.connections}
                        </DataTableCell>
                        <DataTableCell className="px-3 py-3 text-center">
                          {tenant.maxUsers ?? tenant.activeUsers}
                        </DataTableCell>
                        <DataTableCell className="px-3 py-3 text-center">{campaigns}</DataTableCell>
                        <DataTableCell className="px-3 py-3 text-center">
                          {formatTenantTableDate(tenant.createdAt)}
                        </DataTableCell>
                        <DataTableCell className="px-3 py-3">
                          <TenantStatus value={tenant.status} />
                        </DataTableCell>
                        <DataTableCell className="px-4 py-3 text-center">
                          <TenantActions
                            tenant={tenant}
                            onView={() => setSelectedTenant(tenant)}
                            onCredentials={() => setCredentialTenant(tenant)}
                            onConfiguration={() => setConfigurationTenant(tenant)}
                          />
                        </DataTableCell>
                      </DataTableRow>
                    );
                  })}
                </DataTableBody>
              </DataTable>
            </div>
            {paginationFooter}
          </Card>
        </>
      )}
      <TenantSummaryModal tenant={selectedTenant} onClose={() => setSelectedTenant(null)} />
      <TenantCredentialsModal
        tenant={credentialTenant}
        onClose={() => setCredentialTenant(null)}
        onSaved={async () => {
          await load();
          setCredentialTenant(null);
        }}
      />
      <TenantConfigurationModal
        tenant={configurationTenant}
        onClose={() => setConfigurationTenant(null)}
        onSaved={async () => {
          await load();
          setConfigurationTenant(null);
        }}
      />
    </AdminContainer>
  );
}

function TenantCardActions({
  tenant,
  onView,
  onCredentials,
  onConfiguration,
}: {
  tenant: TenantListRow;
  onView: () => void;
  onCredentials: () => void;
  onConfiguration: () => void;
}) {
  return (
    <div
      data-record-actions
      className="flex flex-wrap items-center justify-end gap-1"
      aria-label="Ações da tenant"
    >
      <RecordActionGroup>
        <TenantCardActionIcon icon={Eye} label="Visualizar" onClick={onView} />
        {tenant.status === "ACTIVE" && (
          <CentralAction permission="platform.tenants.update">
            <TenantCardActionIcon
              icon={KeyRound}
              label="Gerenciar credenciais"
              tone="warning"
              onClick={onCredentials}
            />
          </CentralAction>
        )}
        <CentralAction permission="platform.tenants.read">
          <TenantCardActionIcon
            icon={Settings2}
            label="Configuração da Tenant"
            onClick={onConfiguration}
          />
        </CentralAction>
      </RecordActionGroup>
    </div>
  );
}

function TenantCardActionIcon({
  icon: Icon,
  label,
  tone = "primary",
  onClick,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  tone?: "primary" | "warning";
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-surface-1 text-muted-foreground transition ${
        tone === "warning"
          ? "hover:border-amber-300 hover:bg-amber-50 hover:text-amber-700 dark:hover:border-amber-800 dark:hover:bg-amber-950/40 dark:hover:text-amber-300"
          : "action-hover-primary"
      }`}
    >
      <Icon className="h-4 w-4" />
    </button>
  );
}

function TenantActions({
  tenant,
  onView,
  onCredentials,
  onConfiguration,
}: {
  tenant: TenantListRow;
  onView: () => void;
  onCredentials: () => void;
  onConfiguration: () => void;
}) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Ações da Tenant ${tenant.slug}`}
          className="action-hover-primary inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-surface-1 text-muted-foreground transition"
        >
          <MoreVertical className="h-4 w-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuItem
          onSelect={onView}
          className="cursor-pointer focus:bg-blue-50 focus:text-blue-700 dark:focus:bg-blue-950/40 dark:focus:text-blue-300"
        >
          <Eye /> Visualizar
        </DropdownMenuItem>
        {tenant.status === "ACTIVE" && (
          <DropdownMenuItem
            onSelect={onCredentials}
            className="cursor-pointer focus:bg-amber-50 focus:text-amber-700 dark:focus:bg-amber-950/40 dark:focus:text-amber-300"
          >
            <KeyRound /> Gerenciar credenciais
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          onSelect={onConfiguration}
          className="cursor-pointer focus:bg-blue-50 focus:text-blue-700 dark:focus:bg-blue-950/40 dark:focus:text-blue-300"
        >
          <Settings2 /> Configuração da Tenant
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function MobileTenantDetail({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex min-w-0 justify-between gap-3">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words text-right font-medium">{value}</dd>
    </div>
  );
}

function MobileTenantMetric({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="min-w-0 border-r border-border/70 last:border-r-0">
      <dt className="truncate text-[11px] text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 font-semibold">{value}</dd>
    </div>
  );
}

function formatTenantTableDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const formattedDate = new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "America/Sao_Paulo",
  }).format(date);
  const formattedTime = new Intl.DateTimeFormat("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "America/Sao_Paulo",
  }).format(date);
  return `${formattedDate} ${formattedTime}`;
}

const TENANT_LIMIT_FIELDS = [
  ["maxUsers", "Usuários"],
  ["maxDepartments", "Departamentos"],
  ["maxConnections", "Instâncias"],
  ["maxCampaigns", "Campanhas por período"],
  ["maxContacts", "Contatos"],
  ["maxCampaignRecipients", "Destinatários por campanha"],
  ["maxStorageBytes", "Armazenamento (bytes)"],
] as const;

function TenantConfigurationModal(props: {
  tenant: TenantListRow | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  return props.tenant ? (
    <TenantConfigurationRouter key={props.tenant.id} {...props} tenant={props.tenant} />
  ) : null;
}
export function TenantConfigurationRouter({
  tenant,
  onClose,
  onSaved,
}: {
  tenant: TenantListRow;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const user = usePresentedSession((state) => state.user);
  const [policyView, setPolicyView] = React.useState<"policy" | "overrides" | null>(null);
  const detail = useQuery({
    queryKey: ["tenant-access-dispatch", user?.empresaId, user?.id, tenant.id],
    queryFn: () => controlApi.detail(tenant.id),
    refetchOnWindowFocus: false,
  });
  if (detail.isPending || detail.isError)
    return (
      <Modal open title="Configuração da Tenant" onClose={onClose}>
        {detail.isPending ? (
          <p>Carregando...</p>
        ) : (
          <div role="alert">
            <p>Não foi possível identificar a política de acesso desta tenant.</p>
            <Button onClick={() => void detail.refetch()}>Tentar novamente</Button>
          </div>
        )}
      </Modal>
    );
  return policyView === "policy" ? (
    <TenantPolicyManager
      tenantId={tenant.id}
      onClose={onClose}
      onSaved={onSaved}
      onOverrides={() => setPolicyView("overrides")}
    />
  ) : (
    <LegacyTenantConfigurationModal
      tenant={tenant}
      onClose={onClose}
      onSaved={onSaved}
      onPolicy={() => setPolicyView("policy")}
      rootTenant={detail.data.root}
    />
  );
}

function LegacyTenantConfigurationModal({
  tenant,
  onClose,
  onSaved,
  onPolicy,
  rootTenant = false,
}: {
  tenant: TenantListRow | null;
  onPolicy: () => void;
  rootTenant?: boolean;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const user = usePresentedSession((state) => state.user);
  const canWrite = user?.permissions?.includes("platform.tenants.update") === true;
  const [configuration, setConfiguration] = React.useState<PlatformTenantConfiguration | null>(
    null,
  );
  const [modules, setModules] = React.useState({
    chat: true,
    campaigns: false,
    tickets: false,
    telemetry: false,
  });
  const [limits, setLimits] = React.useState<Record<string, string>>({});
  const [loading, setLoading] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    if (!tenant) {
      setConfiguration(null);
      setError("");
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError("");
    void platformApi
      .tenantConfiguration(tenant.id)
      .then((result) => {
        if (cancelled) return;
        setConfiguration(result);
        setModules({
          chat: result.modules.chat !== false,
          campaigns: result.modules.campaigns,
          tickets: result.modules.tickets,
          telemetry: result.modules.telemetry === true,
        });
        setLimits(
          Object.fromEntries(
            TENANT_LIMIT_FIELDS.map(([key]) => {
              const override = result.overrides.limits[key];
              return [key, override == null ? "" : String(override)];
            }),
          ),
        );
      })
      .catch((reason) => {
        if (!cancelled) setError((reason as Error).message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [tenant]);

  const save = async () => {
    if (!tenant || !configuration || !canWrite) return;
    const normalizedLimits: Record<string, number | null> = {};
    for (const [key, label] of TENANT_LIMIT_FIELDS) {
      const raw = limits[key]?.trim() ?? "";
      if (!raw) {
        normalizedLimits[key] = null;
        continue;
      }
      const value = Number(raw);
      if (!Number.isInteger(value) || value < 0) {
        toast.error(`Informe um limite válido para ${label}.`);
        return;
      }
      normalizedLimits[key] = value;
    }
    setSaving(true);
    try {
      await platformApi.updateTenantConfiguration(tenant.id, {
        modules: Object.fromEntries(
          (["chat", "tickets", "telemetry"] as const)
            .filter((key) => modules[key] !== (configuration.modules[key] ?? key === "chat"))
            .map((key) => [key, modules[key]]),
        ),
        limits: normalizedLimits,
      });
      toast.success("Configuração da Tenant atualizada.");
      await onSaved();
    } catch (reason) {
      toast.error((reason as Error).message || "Não foi possível atualizar a configuração.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={Boolean(tenant)}
      onClose={onClose}
      closeOnBackdrop={!saving}
      title="Configuração da Tenant"
      description={tenant ? `Módulos e limites individuais de ${tenant.name}.` : undefined}
      size="lg"
      footer={
        <>
          <Button variant="secondary" size="sm" onClick={onPolicy} disabled={saving}>
            Política de acesso
          </Button>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button
            className="save-action-button"
            onClick={() => void save()}
            disabled={loading || saving || !configuration || !canWrite}
          >
            {saving ? "Salvando..." : registrationSaveLabel(true)}
          </Button>
        </>
      }
    >
      {loading ? (
        <p className="py-8 text-center text-sm text-muted-foreground">Carregando configuração...</p>
      ) : error ? (
        <p className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          {error}
        </p>
      ) : configuration ? (
        <div className="space-y-6">
          <section>
            <h3 className="font-semibold">Módulos</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              A desativação preserva os dados e remove o acesso ao módulo na Tenant.
            </p>
            <div className="mt-3 space-y-2">
              <ModuleToggle
                label="Chat"
                description="Controla menu, permissões e operações do Chat."
                checked={modules.chat}
                disabled={saving || !canWrite || rootTenant}
                onCheckedChange={(checked) =>
                  setModules((current) => ({ ...current, chat: checked }))
                }
              />
              <ModuleToggle
                label="Telemetria"
                description="Controla o acesso à Gestão de Telemetria."
                checked={modules.telemetry}
                disabled={saving || !canWrite || rootTenant}
                onCheckedChange={(checked) =>
                  setModules((current) => ({ ...current, telemetry: checked }))
                }
              />
              <ModuleToggle
                label="Chamados"
                description="Controla menu, permissões e geração de chamados pelo Chat."
                checked={modules.tickets}
                disabled={saving || !canWrite || rootTenant}
                onCheckedChange={(checked) =>
                  setModules((current) => ({ ...current, tickets: checked }))
                }
              />
            </div>
          </section>

          <section className="border-t border-border pt-5">
            <h3 className="font-semibold">Limites do plano</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Deixe vazio para herdar o limite atual do plano contratado.
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {TENANT_LIMIT_FIELDS.map(([key, label]) => (
                <Field key={key} label={label}>
                  <NumberInput
                    min={0}
                    step={1}
                    value={limits[key] ?? ""}
                    placeholder={`Plano: ${configuration.limits[key] ?? "—"}`}
                    disabled={saving || !canWrite}
                    onChange={(event) =>
                      setLimits((current) => ({ ...current, [key]: event.target.value }))
                    }
                  />
                </Field>
              ))}
            </div>
          </section>
        </div>
      ) : null}
    </Modal>
  );
}

function ModuleToggle({
  label,
  description,
  checked,
  disabled,
  onCheckedChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface-1 p-3">
      <div>
        <p className="text-sm font-medium">{label}</p>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      <Switch
        checked={checked}
        disabled={disabled}
        onCheckedChange={onCheckedChange}
        aria-label={`${checked ? "Desabilitar" : "Habilitar"} ${label}`}
      />
    </div>
  );
}

export function TenantCredentialsModal({
  tenant,
  onClose,
  onSaved,
}: {
  tenant: TenantListRow | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const client = tenant?.client ?? tenant?.platformClient;
  const [responsibleName, setResponsibleName] = React.useState("");
  const [responsibleEmail, setResponsibleEmail] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [passwordUnlocked, setPasswordUnlocked] = React.useState(false);
  const [showPassword, setShowPassword] = React.useState(false);
  const [errors, setErrors] = React.useState<Record<string, boolean>>({});
  const [saving, setSaving] = React.useState(false);
  const [loadingAdministrator, setLoadingAdministrator] = React.useState(false);
  const [administratorLoadError, setAdministratorLoadError] = React.useState<string | null>(null);
  const passwordRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    setErrors({});
    setResponsibleName(tenant?.responsibleName ?? client?.responsibleName ?? "");
    setResponsibleEmail(
      (tenant?.responsibleEmail ?? client?.responsibleEmail ?? "").toLocaleLowerCase("en-US"),
    );
    setNewPassword("");
    setPasswordUnlocked(false);
    setShowPassword(false);
    setAdministratorLoadError(null);
    if (!tenant) {
      setLoadingAdministrator(false);
      return;
    }

    let current = true;
    setLoadingAdministrator(true);
    void platformApi
      .tenant(tenant.id)
      .then((detail) => {
        if (!current) return;
        const administrator = detail.detail.users.find(
          (membership) => membership.status === "ACTIVE" && membership.role.key === "tenant_admin",
        );
        if (administrator) {
          setResponsibleName(administrator.presentationName ?? "");
          setResponsibleEmail(administrator.user.email.toLocaleLowerCase("en-US"));
        }
      })
      .catch((reason) => {
        if (!current) return;
        setAdministratorLoadError(
          (reason as Error).message || "Não foi possível carregar o usuário administrador.",
        );
      })
      .finally(() => {
        if (current) setLoadingAdministrator(false);
      });

    return () => {
      current = false;
    };
  }, [client?.responsibleEmail, client?.responsibleName, tenant]);

  React.useEffect(() => {
    setErrors((current) => {
      const next = { ...current };
      if (responsibleName.trim()) delete next.responsibleName;
      if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(responsibleEmail.trim())) delete next.responsibleEmail;
      if (!passwordUnlocked || newPassword.length >= 6) delete next.newPassword;
      return Object.keys(next).length === Object.keys(current).length ? current : next;
    });
  }, [newPassword, passwordUnlocked, responsibleEmail, responsibleName]);

  const save = async () => {
    if (!tenant) return;
    if (loadingAdministrator || administratorLoadError) return;
    const name = responsibleName.trim();
    const email = responsibleEmail.trim().toLowerCase();
    const nextErrors: Record<string, boolean> = {
      ...(!name ? { responsibleName: true } : {}),
      ...(!email ? { responsibleEmail: true } : {}),
      ...(passwordUnlocked && !newPassword ? { newPassword: true } : {}),
    };
    if (Object.keys(nextErrors).length) {
      setErrors(nextErrors);
      showRequiredFieldsToast(
        [
          ["responsibleName", "Nome do responsável"],
          ["responsibleEmail", "E-mail do responsável"],
          ["newPassword", "Nova senha"],
        ]
          .filter(([key]) => nextErrors[key])
          .map(([, label]) => label),
      );
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setErrors({ responsibleEmail: true });
      return toast.error("Informe um e-mail válido.");
    }
    if (passwordUnlocked && newPassword.length < 6) {
      setErrors({ newPassword: true });
      return toast.error("A nova senha deve ter ao menos 6 caracteres.");
    }
    setSaving(true);
    try {
      await platformApi.updateTenantAdministratorCredentials(tenant.id, {
        responsibleName: name,
        responsibleEmail: email,
        ...(passwordUnlocked ? { newPassword } : {}),
      });
      await onSaved();
      toast.success("Credenciais do administrador atualizadas.");
    } catch (reason) {
      toast.error((reason as Error).message || "Não foi possível atualizar as credenciais.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={Boolean(tenant)}
      onClose={onClose}
      closeOnBackdrop={!saving}
      title="Gerenciar credenciais do usuário administrador"
      description="As alterações serão refletidas também na Configuração da Empresa da Tenant."
      size="lg"
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button
            className="save-action-button"
            onClick={() => void save()}
            disabled={saving || loadingAdministrator || Boolean(administratorLoadError)}
          >
            {saving ? "Salvando..." : registrationSaveLabel(true)}
          </Button>
        </>
      }
    >
      {administratorLoadError && (
        <div className="mb-3 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          {administratorLoadError}
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nome do responsável *">
          <Input
            value={responsibleName}
            onChange={(event) => setResponsibleName(event.target.value)}
            disabled={saving || loadingAdministrator}
            className={requiredFieldClassName(Boolean(errors.responsibleName))}
            aria-invalid={Boolean(errors.responsibleName)}
          />
        </Field>
        <Field label="E-mail do responsável *">
          <EmailInput
            value={responsibleEmail}
            onChange={(event) => setResponsibleEmail(event.target.value.toLocaleLowerCase("en-US"))}
            disabled={saving || loadingAdministrator}
            className={requiredFieldClassName(Boolean(errors.responsibleEmail))}
            aria-invalid={Boolean(errors.responsibleEmail)}
          />
        </Field>
        <Field label={passwordUnlocked ? "Nova senha *" : "Nova senha"}>
          <div className="relative">
            <Input
              ref={passwordRef}
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              disabled={!passwordUnlocked || saving}
              placeholder={passwordUnlocked ? "Digite a nova senha" : "Senha protegida"}
              className={`pr-20 ${requiredFieldClassName(Boolean(errors.newPassword))}`}
              aria-invalid={Boolean(errors.newPassword)}
            />
            <button
              type="button"
              aria-label={passwordUnlocked ? "Bloquear alteração de senha" : "Alterar senha"}
              disabled={saving}
              onClick={() => {
                if (passwordUnlocked) {
                  setPasswordUnlocked(false);
                  setShowPassword(false);
                  setNewPassword("");
                  return;
                }
                setPasswordUnlocked(true);
                requestAnimationFrame(() => passwordRef.current?.focus());
              }}
              className={`absolute right-3 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center text-muted-foreground transition ${passwordUnlocked ? "hover:text-red-600" : "hover:text-blue-600"}`}
            >
              {passwordUnlocked ? <LockOpen className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
            </button>
            {passwordUnlocked && (
              <button
                type="button"
                aria-label={showPassword ? "Ocultar senha" : "Visualizar senha"}
                disabled={saving}
                onClick={() => setShowPassword((value) => !value)}
                className="absolute right-10 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center text-muted-foreground transition hover:text-primary"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            )}
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Se o primeiro acesso ainda estiver pendente, esta senha será temporária e deverá ser
            substituída pelo administrador ao entrar.
          </p>
        </Field>
      </div>
    </Modal>
  );
}

function TenantSummaryModal({
  tenant,
  onClose,
}: {
  tenant: TenantListRow | null;
  onClose: () => void;
}) {
  const client = tenant?.client ?? tenant?.platformClient;
  const campaigns =
    tenant?.maxCampaigns ?? tenant?.plan?.limits?.campaigns ?? tenant?.campaigns ?? 0;

  return (
    <Modal
      open={Boolean(tenant)}
      onClose={onClose}
      title="Resumo da tenant"
      description="Consulta em modo somente leitura."
      size="lg"
      footer={
        tenant && (
          <>
            <Button variant="secondary" onClick={onClose}>
              Fechar
            </Button>
            <Link
              to="/admin/tenants/$tenantId"
              params={{ tenantId: tenant.id }}
              onClick={onClose}
              className="inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition hover:bg-primary/90"
            >
              Ver detalhes completos
            </Link>
          </>
        )
      }
    >
      {tenant && (
        <div className="grid gap-3 sm:grid-cols-2">
          <ReadOnly label="Cliente" value={client?.name ?? tenant.name} />
          <ReadOnly
            label="Responsável"
            value={tenant.responsibleName ?? client?.responsibleName ?? "Não informado"}
          />
          <ReadOnly
            label="E-mail"
            value={tenant.responsibleEmail ?? client?.responsibleEmail ?? "Não informado"}
          />
          <ReadOnly label="Tenant" value={tenant.name} />
          <ReadOnly label="Domínio" value={tenant.slug} />
          <ReadOnly label="Plano" value={tenant.plan?.name ?? "Sem plano"} />
          <ReadOnly label="Status" value={<TenantStatus value={tenant.status} />} />
          <ReadOnly label="Assinatura" value={tenant.subscriptionStatus ?? "Não informada"} />
          <ReadOnly
            label="Instâncias"
            value={String(tenant.maxConnections ?? tenant.connections)}
          />
          <ReadOnly label="Usuários" value={String(tenant.maxUsers ?? tenant.activeUsers)} />
          <ReadOnly label="Campanhas" value={String(campaigns)} />
          <ReadOnly label="Data de criação" value={fmtDate(new Date(tenant.createdAt).getTime())} />
        </div>
      )}
    </Modal>
  );
}

function ReadOnly({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-border bg-surface-1 px-3 py-2">
      <div className="text-[11px] uppercase tracking-widest text-muted-foreground">{label}</div>
      <div className="mt-1 text-sm font-medium">{value}</div>
    </div>
  );
}

function TenantStatus({ value }: { value: string }) {
  const labels: Record<string, string> = {
    ACTIVE: "Ativo",
    PROVISIONING: "Em configuração",
    TRIAL: "Em configuração",
    SUSPENDED: "Suspenso",
    TERMINATED: "Cancelado",
  };
  const tone =
    value === "ACTIVE"
      ? "success"
      : value === "SUSPENDED"
        ? "info"
        : value === "TERMINATED"
          ? "destructive"
          : "warning";
  return <Badge tone={tone}>{labels[value] ?? value}</Badge>;
}
