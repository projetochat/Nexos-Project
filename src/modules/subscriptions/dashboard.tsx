import { DashboardGrid } from "@/components/trixus-library/dashboard-grid";
import { DashboardDrillScroll } from "@/components/trixus-library/dashboard-drill-scroll";
import { useDashboardDrillPages } from "@/hooks/use-dashboard-drill-pages";
import { displayDateTime } from "@/lib/format";
import { FilterGrid } from "@/components/trixus-library";
import { FilterPeriodDateFields, type FilterDateSelection } from "@/components/trixus-library";
import { datesForOperationalPeriod } from "@/lib/operational-filters";
import { RefreshButton, RefreshContent, useManualRefresh } from "@/components/trixus-library";
import { ClearFiltersButton } from "@/components/trixus-library";
import { IndicatorCard } from "@/components/trixus-library";
import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  RefreshCw,
  Package,
  ClipboardPen,
  CreditCard,
  Receipt,
  Banknote,
  Wallet,
  Clock3,
} from "lucide-react";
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
  usePresentedSession,
  captureUnifiedSessionRequestGuard,
} from "@/lib/unified-session-runtime";
import { subscriptionsApi } from "./api";
import {
  defaultSubscriptionComponents,
  subscriptionComponentData,
  subscriptionGroupingOptions,
  subscriptionMoneyMetric,
  SUBSCRIPTION_NATIVE_IDS,
  type SubscriptionDashboardData,
} from "./dashboard-model";
export function SubscriptionsDashboard({ navigation }: { navigation: React.ReactNode }) {
  const user = usePresentedSession((s) => s.user);
  const scope = JSON.stringify([user?.empresaId, user?.id]);
  return <SubscriptionDashboardWorkspace key={scope} scope={scope} navigation={navigation} />;
}
function SubscriptionDashboardWorkspace({
  navigation,
  scope,
}: {
  navigation: React.ReactNode;
  scope: string;
}) {
  const user = usePresentedSession((s) => s.user);
  const detailScope = JSON.stringify([scope, user?.roleKey, user?.permissions]);
  const [dateSelection, setDateSelection] = React.useState<FilterDateSelection>(() => ({
    period: "today",
    ...datesForOperationalPeriod("today"),
  }));
  const [planId, setPlanId] = React.useState("");
  const [productId, setProductId] = React.useState("");
  const validDates =
    /^\d{4}-\d{2}-\d{2}$/.test(dateSelection.start) &&
    /^\d{4}-\d{2}-\d{2}$/.test(dateSelection.end) &&
    dateSelection.start <= dateSelection.end;
  const [drill, setDrill] = React.useState<{
    group: string;
    segment: string;
    title: string;
    componentId: string;
    inline: boolean;
    page: number;
  } | null>(null);
  React.useEffect(() => setDrill(null), [detailScope]);
  const canReadDetail = (group: string) =>
    user?.permissions?.includes(
      group === "invoicesStatus" ? "subscriptions.finance.read" : "subscriptions.contracts.read",
    ) === true;
  const details = useDashboardDrillPages({
    queryKey: [
      "subscriptions",
      "dashboard-details",
      detailScope,
      planId,
      productId,
      dateSelection.start,
      dateSelection.end,
      drill,
    ],
    enabled: !!drill && canReadDetail(drill.group) && validDates,
    queryFn: async ({ page }) => {
      const current = captureUnifiedSessionRequestGuard();
      const result = await subscriptionsApi.dashboardDetails({
        from: dateSelection.start,
        to: dateSelection.end,
        planId: planId || undefined,
        productId: productId || undefined,
        drillGroup: drill!.group,
        drillSegment: drill!.segment,
        page,
      });
      current();
      return result;
    },
  });
  const detailContent = () =>
    drill && !canReadDetail(drill.group) ? (
      <p role="alert">Acesso ao detalhamento indisponível.</p>
    ) : (
      <>
        {details.isPending ? (
          <p>Carregando…</p>
        ) : details.isError || !details.data ? (
          <p role="alert">Não foi possível carregar o detalhamento.</p>
        ) : (
          <>
            <p className="mb-3 text-xs text-muted-foreground">{details.data.total} registros</p>
            <DashboardDrillScroll {...details}>
              <ul className="divide-y divide-border">
                {details.data.items.map((item) => (
                  <li key={item.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
                    <span>
                      {item.number} · {displayDateTime(item.date)}
                    </span>
                    <span>
                      {new Intl.NumberFormat("pt-BR", {
                        style: "currency",
                        currency: item.currency,
                      }).format(item.amountCents / 100)}
                    </span>
                  </li>
                ))}
              </ul>
            </DashboardDrillScroll>
          </>
        )}
      </>
    );
  const [open, setOpen] = React.useState(false);
  const [expected, setExpected] = React.useState(0);
  const client = useQueryClient();
  const manualRefresh = useManualRefresh();
  const configurationKey = ["subscriptions", "dashboard-configuration", scope];
  const configuration = useQuery({
    queryKey: configurationKey,
    queryFn: async () => {
      const current = captureUnifiedSessionRequestGuard();
      const result = await subscriptionsApi.dashboardConfiguration();
      current();
      return result;
    },
  });
  const query = useQuery({
    queryKey: [
      "subscriptions",
      "dashboard",
      scope,
      planId,
      productId,
      dateSelection.start,
      dateSelection.end,
    ],
    enabled: validDates,
    queryFn: async () => {
      const current = captureUnifiedSessionRequestGuard();
      if (!validDates) throw new Error("Informe um intervalo de datas válido.");
      const result = await subscriptionsApi.dashboard(undefined, "BRL", {
        planId: planId || undefined,
        productId: productId || undefined,
        from: dateSelection.start,
        to: dateSelection.end,
      });
      current();
      return result;
    },
    staleTime: 30000,
  });
  const components = configuration.data?.components ?? defaultSubscriptionComponents();
  return (
    <PageContainer className="max-w-none">
      <SectionHeader
        title="Dashboards"
        unwrapTitle
        actions={
          <div className="flex gap-2">
            <RefreshButton
              refresh={manualRefresh}
              fetching={query.isFetching}
              onRefresh={() => query.refetch({ throwOnError: true })}
            />
            {configuration.data?.canConfigure && (
              <DashboardSettingsButton
                onClick={() => {
                  setExpected(configuration.data.revision);
                  setOpen(true);
                }}
              />
            )}
          </div>
        }
      />
      {navigation}
      <Card className="mb-3 p-4">
        <FilterGrid className="grid gap-3">
          <Field label="Produto">
            <Select
              value={productId}
              onChange={(event) => {
                setProductId(event.target.value);
                setPlanId("");
              }}
            >
              <option value="">Todos</option>
              {query.data?.filters?.products?.map((product) => (
                <option key={product.id} value={product.id}>
                  {product.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Plano">
            <Select value={planId} onChange={(event) => setPlanId(event.target.value)}>
              <option value="">Todos</option>
              {query.data?.filters?.plans.map((plan) => (
                <option key={plan.id} value={plan.id}>
                  {plan.name}
                </option>
              ))}
            </Select>
          </Field>
          <FilterPeriodDateFields {...dateSelection} onChange={setDateSelection} />
          {(planId || productId || dateSelection.period !== "today") && (
            <ClearFiltersButton
              onClick={() => {
                setPlanId("");
                setProductId("");
                setDateSelection({ period: "today", ...datesForOperationalPeriod("today") });
              }}
            />
          )}
        </FilterGrid>
      </Card>
      <RefreshContent refreshing={manualRefresh.refreshing}>
        {query.isPending || configuration.isPending ? (
          <div data-card-grid role="status" className="grid gap-3 md:grid-cols-4">
            {Array.from({ length: 8 }, (_, i) => (
              <Card key={i} className="h-28 animate-pulse bg-surface-2">
                {null}
              </Card>
            ))}
          </div>
        ) : query.isError || configuration.isError ? (
          <Card>
            <p role="alert">Não foi possível carregar os indicadores de Assinaturas.</p>
            <Button
              variant="secondary"
              onClick={() => {
                void query.refetch();
                void configuration.refetch();
              }}
            >
              Tentar novamente
            </Button>
          </Card>
        ) : (
          <DashboardGrid cardLayout="widgets-two">
            {components
              .filter((component) => component.visible)
              .map((component) => (
                <div
                  key={component.id}
                  className={
                    component.columns <= 2
                      ? dashboardColumnClass(component.columns)
                      : component.columns === 3
                        ? "md:col-span-2 xl:col-span-3"
                        : "md:col-span-2 xl:col-span-4"
                  }
                  data-dashboard-columns={component.columns}
                  data-dashboard-visualization={component.visualization}
                >
                  <SubscriptionWidget
                    component={component}
                    data={query.data}
                    onDrillDown={
                      query.data?.drillDownSupported &&
                      canReadDetail(component.groupBy) &&
                      ["invoicesStatus", "contractsStatus"].includes(component.groupBy)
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
                </div>
              ))}
          </DashboardGrid>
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
      {configuration.data?.canConfigure && (
        <DashboardEditorModal
          title="Config. Dashboard - Assinaturas"
          open={open}
          onClose={() => setOpen(false)}
          components={components}
          customFields={[]}
          sourceOptions={[{ value: "records", label: "Assinaturas" }]}
          groupingOptions={subscriptionGroupingOptions}
          resolveData={(component) => subscriptionComponentData(component, query.data)}
          renderPreview={(component) => (
            <SubscriptionWidget component={component} data={query.data} />
          )}
          createComponent={() => ({
            ...defaultSubscriptionComponents()[0],
            id: crypto.randomUUID(),
            title: "Novo componente",
          })}
          restoreComponents={() => defaultSubscriptionComponents()}
          nativeComponentIds={SUBSCRIPTION_NATIVE_IDS}
          onChange={() => {}}
          onSave={async (next) => {
            const current = captureUnifiedSessionRequestGuard();
            const result = await subscriptionsApi
              .saveDashboardConfiguration(next, expected)
              .catch(async (error) => {
                await configuration.refetch();
                throw error;
              });
            current();
            client.setQueryData(configurationKey, result);
          }}
        />
      )}
    </PageContainer>
  );
}
function SubscriptionWidget({
  component,
  data,
  onDrillDown,
  drillDown,
  onDrillDownClose,
}: {
  component: DashboardComponentConfig;
  data: SubscriptionDashboardData | undefined;
  onDrillDown?: React.ComponentProps<typeof DashboardComponentRenderer>["onDrillDown"];
  drillDown?: React.ReactNode;
  onDrillDownClose?: () => void;
}) {
  const values = subscriptionComponentData(component, data);
  const MetricIcon = (
    {
      productsActive: Package,
      plansActive: ClipboardPen,
      contractsActive: CreditCard,
      invoiced: Receipt,
      paid: Banknote,
      outstanding: Wallet,
      overdue: Clock3,
    } as Record<string, typeof Package>
  )[component.groupBy];
  if (
    data &&
    component.visualization === "cards" &&
    component.valueMode === "count" &&
    ["productsActive", "plansActive", "contractsActive"].includes(component.groupBy)
  )
    return (
      <IndicatorCard
        label={component.title}
        valueClassName="!text-2xl"
        icon={MetricIcon ? <MetricIcon /> : undefined}
        value={(values[0]?.total ?? 0).toLocaleString("pt-BR")}
        subtitle="Situação atual"
        className="h-full"
      />
    );

  if (
    data &&
    component.visualization === "cards" &&
    component.valueMode === "count" &&
    subscriptionMoneyMetric(component.groupBy)
  )
    return (
      <IndicatorCard
        label={component.title}
        valueClassName="!text-2xl"
        icon={MetricIcon ? <MetricIcon /> : undefined}
        value={new Intl.NumberFormat("pt-BR", {
          style: "currency",
          currency: data.currency,
        }).format(values[0]?.total ?? 0)}
        subtitle={`${data.period.includes(" a ") ? "Período" : "Competência"} ${data.period}`}
        className="h-full"
      />
    );
  return (
    <DashboardComponentRenderer
      title={component.title}
      visualization={component.visualization}
      columns={component.columns}
      valueMode={component.valueMode}
      labelAngle={component.labelAngle}
      data={values}
      onDrillDown={onDrillDown}
      drillDown={drillDown}
      onDrillDownClose={onDrillDownClose}
    />
  );
}
