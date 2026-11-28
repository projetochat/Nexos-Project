import {
  TELEMETRY_METRICS,
  defaultTelemetryComponents,
  telemetryComponentData,
  exportTelemetryReport,
  telemetryMetricTone,
} from "@/modules/telemetry/dashboard-data";
import { DashboardGrid } from "@/components/trixus-library/dashboard-grid";
import { DashboardDrillScroll } from "@/components/trixus-library/dashboard-drill-scroll";
import { useDashboardDrillPages } from "@/hooks/use-dashboard-drill-pages";
import { displayDateTime } from "@/lib/format";
import { TelemetryLookup } from "./lookup";
import { FilterGrid } from "@/components/trixus-library";
import { datesForOperationalPeriod } from "@/lib/operational-filters";
import { RefreshButton, RefreshContent, useManualRefresh } from "@/components/trixus-library";
import { FilterPeriodDateFields } from "@/components/trixus-library";
import { localFilterDate, telemetryFilterDateRange } from "@/lib/filter-date-ranges";
import type { OperationalPeriod } from "@/lib/trixus-api";
import { ClearFiltersButton } from "@/components/trixus-library";
import { IndicatorCard } from "@/components/trixus-library";
import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw, Download, Car, Users, Bell, Clock3, CheckCircle2 } from "lucide-react";
import { PageContainer } from "@/components/app-shell";
import {
  Button,
  Card,
  Field,
  Input,
  Modal,
  Select,
  SectionHeader,
} from "@/components/trixus-library";
import { DashboardSettingsButton } from "@/components/module-dashboard-settings";
import { DashboardEditorModal } from "@/components/dashboard-editor-modal";
import { DashboardComponentRenderer } from "@/components/dashboard-component-renderer";
import { dashboardColumnClass, type DashboardComponentConfig } from "@/lib/dashboard-components";
import {
  telemetryApi,
  telemetryManagementApi as api,
  type TelemetryDashboardData,
  type TelemetryFilters,
} from "./api";
import { useTelemetryAccess } from "./access";
export function TelemetryDashboard({
  navigation,
  reports = false,
}: {
  navigation?: React.ReactNode;
  reports?: boolean;
}) {
  const access = useTelemetryAccess("telemetry.dashboard.read");
  return <TelemetryDashboardWorkspace key={access.key} navigation={navigation} reports={reports} />;
}
function TelemetryDashboardWorkspace({
  navigation,
  reports,
}: {
  navigation?: React.ReactNode;
  reports: boolean;
}) {
  const access = useTelemetryAccess("telemetry.dashboard.read");
  const qc = useQueryClient();
  const manualRefresh = useManualRefresh();
  const [period, setPeriod] = React.useState<OperationalPeriod>("today");
  const [filters, setFilters] = React.useState<TelemetryFilters>(() => {
    const dates = datesForOperationalPeriod("today");
    return telemetryFilterDateRange(dates.start, dates.end);
  });
  const [open, setOpen] = React.useState(false);
  const [revision, setRevision] = React.useState(0);
  const configKey = ["telemetry-dashboard-configuration", access.key];
  const config = useQuery({
    queryKey: configKey,
    queryFn: ({ signal }) => api.configuration(signal),
    enabled: access.allowed,
  });
  const query = useQuery({
    queryKey: ["telemetry-dashboard", access.key, filters],
    queryFn: ({ signal }) => api.dashboard(filters, signal),
    enabled: access.allowed,
  });
  const components = (config.data?.components ?? defaultTelemetryComponents()).map((component) =>
    component.groupBy === "total" && component.title === "Total de ocorrências"
      ? { ...component, title: "Total ocorrências" }
      : component.groupBy === "activeVehicles" && component.title === "Veículos cadastrados ativos"
        ? { ...component, title: "Veículos ativos" }
        : component.groupBy === "monitoredCustomers" && component.title === "Clientes monitorados"
          ? { ...component, title: "Monitorados" }
          : component,
  );
  const [drill, setDrill] = React.useState<{
    group: string;
    segment: string;
    title: string;
    componentId: string;
    inline: boolean;
    page: number;
  } | null>(null);
  const canRead = access.user?.permissions?.includes("telemetry.read") === true;
  const detailScope = JSON.stringify([access.key, access.user?.roleKey, access.user?.permissions]);
  React.useEffect(() => setDrill(null), [detailScope]);
  const details = useDashboardDrillPages({
    queryKey: ["telemetry-dashboard-details", detailScope, filters, drill],
    enabled: !!drill && !!query.data?.drillDownSupported && access.allowed && canRead,
    queryFn: ({ page, signal }) =>
      telemetryApi.list(
        { ...filters, drillGroup: drill!.group, drillSegment: drill!.segment },
        page,
        signal,
      ),
  });
  const detailContent = () =>
    !canRead || !access.allowed ? (
      <p role="alert">Acesso ao detalhamento indisponível.</p>
    ) : (
      <>
        {details.isPending ? (
          <p>Carregando…</p>
        ) : details.isError || !details.data ? (
          <p role="alert">Não foi possível carregar o detalhamento.</p>
        ) : (
          <>
            <p className="mb-3 text-xs text-muted-foreground">{details.data.total} ocorrências</p>
            <DashboardDrillScroll {...details}>
              <ul className="divide-y divide-border">
                {details.data.items.map((item) => (
                  <li key={item.id} className="py-2 text-sm">
                    <span>
                      {item.name} · {item.plate ?? "Sem placa"}
                    </span>
                    <span className="ml-3 text-xs text-muted-foreground">
                      {displayDateTime(item.occurredAt)}
                    </span>
                  </li>
                ))}
              </ul>
            </DashboardDrillScroll>
          </>
        )}
      </>
    );
  const data = query.data;
  const canConfigure = access.user?.permissions?.includes("telemetry.dashboard.configure") === true;
  const download = () => {
    if (!data) return;
    const url = URL.createObjectURL(
      new Blob([exportTelemetryReport(data)], { type: "text/csv;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "telemetria-por-cliente.csv";
    a.click();
    URL.revokeObjectURL(url);
  };
  if (!access.allowed)
    return (
      <PageContainer>
        <p>
          {access.pending
            ? "Carregando permissões..."
            : "Seu perfil não possui acesso ao Dashboard de Telemetria."}
        </p>
      </PageContainer>
    );
  return (
    <PageContainer>
      <div className="space-y-3">
        <SectionHeader
          title={reports ? "Relatórios" : "Dashboards"}
          subtitle={reports ? "Indicadores operacionais de telemetria." : undefined}
          actions={
            <div className="flex gap-2">
              <RefreshButton
                refresh={manualRefresh}
                fetching={query.isFetching}
                onRefresh={() => query.refetch({ throwOnError: true })}
              />
              {reports ? (
                <Button variant="secondary" onClick={download} disabled={!data}>
                  <Download className="h-4 w-4" />
                  Exportar
                </Button>
              ) : (
                canConfigure && (
                  <DashboardSettingsButton
                    disabled={!config.data || config.isError}
                    onClick={() => {
                      setRevision(config.data!.revision);
                      setOpen(true);
                    }}
                  />
                )
              )}
            </div>
          }
        />
        {navigation}
        <Card>
          <FilterGrid className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Classificação">
              <Select
                value={filters.severity ?? ""}
                onChange={(e) =>
                  setFilters((f) => ({ ...f, severity: e.target.value || undefined }))
                }
              >
                <option value="">Todas</option>
                <option value="normal">Normal</option>
                <option value="alert">Alerta</option>
                <option value="urgent">Urgente</option>
              </Select>
            </Field>
            <TelemetryLookup
              kind="integrations"
              label="Plataforma"
              emptyLabel="Todas"
              value={filters.integrationId ?? ""}
              onChange={(id) =>
                setFilters((current) => ({ ...current, integrationId: id || undefined }))
              }
            />
            <TelemetryLookup
              kind="customers"
              label="Cliente"
              emptyLabel="Todos"
              value={filters.customerId ?? ""}
              onChange={(id) =>
                setFilters((current) => ({ ...current, customerId: id || undefined }))
              }
            />
            <FilterPeriodDateFields
              period={period}
              start={localFilterDate(filters.from)}
              end={localFilterDate(filters.to, true)}
              startLabel="Data inicial"
              endLabel="Data final"
              onChange={(value) => {
                setPeriod(value.period);
                setFilters((current) => ({
                  ...current,
                  ...telemetryFilterDateRange(value.start, value.end),
                }));
              }}
            />
            {(filters.severity ||
              filters.integrationId ||
              filters.customerId ||
              period !== "today") && (
              <div className="flex items-end">
                <ClearFiltersButton
                  onClick={() => {
                    const dates = datesForOperationalPeriod("today");
                    setFilters(telemetryFilterDateRange(dates.start, dates.end));
                    setPeriod("today");
                  }}
                />
              </div>
            )}
          </FilterGrid>
        </Card>
        <RefreshContent refreshing={manualRefresh.refreshing}>
          {query.isError ? (
            <Card>
              <p role="alert">
                Não foi possível carregar os indicadores. Revise o período e tente novamente.
              </p>
            </Card>
          ) : config.isError ? (
            <Card>
              <p role="alert">Não foi possível carregar a configuração do dashboard.</p>
              <Button onClick={() => void config.refetch()}>Tentar novamente</Button>
            </Card>
          ) : query.isPending || config.isPending ? (
            <Card>Carregando indicadores...</Card>
          ) : (
            <>
              <DashboardGrid cardLayout="widgets-two">
                {components
                  .filter((x) => x.visible)
                  .map((component) => {
                    const values = telemetryComponentData(component, data);
                    return (
                      <div
                        key={component.id}
                        className={dashboardColumnClass(component.columns)}
                        data-dashboard-columns={component.columns}
                        data-dashboard-visualization={component.visualization}
                      >
                        {component.visualization === "cards" &&
                        component.valueMode === "count" &&
                        values.length === 1 ? (
                          <IndicatorCard
                            variant="horizontal"
                            titleAs="h2"
                            label={component.title}
                            value={values[0].total.toLocaleString("pt-BR")}
                            icon={<TelemetryMetricIcon metric={component.groupBy} />}
                            iconClassName={telemetryMetricTone(component.groupBy)}
                          />
                        ) : (
                          <DashboardComponentRenderer
                            compact
                            preserveAllItems
                            title={component.title}
                            visualization={component.visualization}
                            columns={component.columns}
                            valueMode={component.valueMode}
                            labelAngle={component.labelAngle}
                            data={values}
                            onDrillDown={
                              data?.drillDownSupported &&
                              canRead &&
                              component.visualization !== "cards" &&
                              component.visualization !== "line" &&
                              ["severity", "customers", "operators", "types", "vehicles"].includes(
                                component.groupBy,
                              )
                                ? (item, context) => {
                                    if (item.id)
                                      setDrill({
                                        group: component.groupBy,
                                        segment: item.id,
                                        title: `${component.title} — ${item.nome}`,
                                        componentId: component.id,
                                        inline: !!context?.maximized,
                                        page: 1,
                                      });
                                  }
                                : undefined
                            }
                            drillDown={
                              drill?.inline && drill.componentId === component.id ? (
                                <>
                                  <Button variant="outline" onClick={() => setDrill(null)}>
                                    Voltar ao gráfico
                                  </Button>
                                  <h2 className="my-3 text-sm font-medium">{drill.title}</h2>
                                  {detailContent()}
                                </>
                              ) : undefined
                            }
                            onDrillDownClose={() => setDrill(null)}
                          />
                        )}
                      </div>
                    );
                  })}
              </DashboardGrid>
              {data?.total === 0 && <Card>Nenhuma ocorrência no período selecionado.</Card>}
            </>
          )}
        </RefreshContent>
        <Modal
          open={!!drill && !drill.inline}
          onClose={() => setDrill(null)}
          title={drill?.title ?? "Detalhamento"}
          size="lg"
          className="!max-h-[70dvh] [&>div:nth-child(2)]:flex [&>div:nth-child(2)]:flex-col [&>div:nth-child(2)]:overflow-hidden [&_[role=region]]:min-h-0"
        >
          {detailContent()}
        </Modal>
        {canConfigure && (
          <DashboardEditorModal
            persistRestore
            open={open}
            onClose={() => setOpen(false)}
            title="Config. Dashboard - Telemetria"
            components={components}
            customFields={[]}
            resolveData={(component) => telemetryComponentData(component, data)}
            sourceOptions={[{ value: "records", label: "Telemetria" }]}
            groupingOptions={() =>
              TELEMETRY_METRICS.map(([value, label]) => ({ value, label, section: "native" }))
            }
            nativeComponentIds={new Set(TELEMETRY_METRICS.map(([id]) => id))}
            restoreComponents={defaultTelemetryComponents}
            createComponent={() => ({
              ...defaultTelemetryComponents()[0],
              id: crypto.randomUUID(),
              title: "Novo componente",
            })}
            onChange={() => {}}
            onSave={async (values) => {
              const result = await api.saveConfiguration(revision, values);
              qc.setQueryData(configKey, result);
              setOpen(false);
            }}
          />
        )}
      </div>
    </PageContainer>
  );
}

function TelemetryMetricIcon({ metric }: { metric: string }) {
  const Icon =
    metric === "activeVehicles"
      ? Car
      : metric === "monitoredCustomers"
        ? Users
        : metric === "completed"
          ? CheckCircle2
          : ["in_treatment", "awaiting_customer"].includes(metric)
            ? Clock3
            : Bell;
  const colors: Record<string, string> = {
    total: "text-blue-600 dark:text-blue-400",
    new: "text-emerald-600 dark:text-emerald-400",
    in_treatment: "text-amber-600 dark:text-amber-400",
    awaiting_customer: "text-orange-600 dark:text-orange-400",
    completed: "text-emerald-600 dark:text-emerald-400",
    monitoredCustomers: "text-cyan-600 dark:text-cyan-400",
    activeVehicles: "text-indigo-600 dark:text-indigo-400",
  };
  return <Icon className={`h-5 w-5 ${colors[metric] ?? "text-primary"}`} />;
}
