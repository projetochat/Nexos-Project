import { chatDistributionData } from "@/lib/dashboard-chat-distribution";
import { WaitingCustomersCard } from "@/components/chat-waiting-alerts";
import { DashboardGrid } from "@/components/trixus-library/dashboard-grid";
import { DashboardDrillScroll } from "@/components/trixus-library/dashboard-drill-scroll";
import { useDashboardDrillPages } from "@/hooks/use-dashboard-drill-pages";
import {
  RefreshButton,
  RefreshLoading,
  RefreshContent,
  useManualRefresh,
} from "@/components/trixus-library";
import { dashboardAccess, firstAllowedDashboard } from "@/lib/dashboard-access";
import { TelemetryDashboard } from "@/modules/telemetry/dashboard";
import { SubscriptionsDashboard } from "@/modules/subscriptions/dashboard";
import { DashboardSettingsButton } from "@/components/module-dashboard-settings";
import { TicketsDashboard } from "@/modules/tickets/dashboard";
import { tenantModules, useTenantEntitlements } from "@/hooks/use-tenant-entitlements";
import { CentralDashboard } from "./admin.index";
import { canAccessCentralRoute } from "@/lib/central-module";
import { normalizePlatformDashboardSearch } from "@/lib/platform-dashboard-search";
import * as React from "react";
import { createFileRoute, Link, useNavigate, redirect } from "@tanstack/react-router";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Clock,
  MessagesSquare,
  PauseCircle,
  Play,
  RefreshCw,
  UserPlus,
} from "lucide-react";
import { toast } from "sonner";
import { AppShell, PageContainer } from "@/components/app-shell";
import { DashboardFiltersBar } from "@/components/dashboard-filters";
import { DashboardEditorModal } from "@/components/dashboard-editor-modal";
import { DashboardMaximizeFrame } from "@/components/dashboard-maximize-frame";
import { MessageTrafficWidget } from "@/components/message-traffic-widget";
import {
  DashboardComponentRenderer,
  type DashboardVisualDatum,
} from "@/components/dashboard-component-renderer";
import { Button, Card, KPI, Modal, SectionHeader } from "@/components/trixus-library";
import { num, relativeTime } from "@/lib/format";
import { conversationApi, crmApi, operationsApi } from "@/lib/trixus-api";
import {
  DEFAULT_OPERATIONAL_FILTERS,
  datesForOperationalPeriod,
  type OperationalReportFilters,
} from "@/lib/operational-filters";
import { QUEUE_ICON_COLOR, useQueuePrefs, type QueueId } from "@/lib/queue-prefs";
import { usePresentedSession as useSession } from "@/lib/unified-session-runtime";
import { onRealtimeEvent } from "@/lib/realtime/client";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  DASHBOARD_NATIVE_REVISION,
  MESSAGE_TRAFFIC_LABEL_ANGLE,
  usesAutomaticDashboardLabelAngle,
  DEFAULT_DASHBOARD_COMPONENTS,
  dashboardColumnClass,
  parseDashboardPreferences,
  type DashboardComponentConfig,
} from "@/lib/dashboard-components";

import {
  recentConversationDestination,
  recentConversationTab,
  resolveRecentConversationDestination,
} from "@/lib/dashboard-recent-location";
import { setInboxTab } from "@/lib/inbox-tab-state";

export const Route = createFileRoute("/")({
  validateSearch: (
    search: Record<string, unknown>,
  ): ReturnType<typeof normalizePlatformDashboardSearch> & {
    dashboard?: "chat" | "admin" | "tickets" | "subscriptions" | "telemetry";
  } => ({
    ...normalizePlatformDashboardSearch(search),
    dashboard: ["admin", "chat", "tickets", "subscriptions", "telemetry"].includes(
      String(search.dashboard),
    )
      ? (search.dashboard as "admin" | "chat" | "tickets" | "subscriptions" | "telemetry")
      : undefined,
  }),
  beforeLoad: ({ search }) => {
    const destinations = {
      admin: "/dashboard-admin",
      chat: "/dashboard-chat",
      tickets: "/dashboard-chamados",
      subscriptions: "/dashboard-assinaturas",
      telemetry: "/dashboard-telemetria",
    } as const;
    if (search.dashboard) {
      const { dashboard, ...filters } = search;
      throw redirect({ to: destinations[dashboard], search: filters, replace: true });
    }
  },
  component: DashboardHub,
});

function DashboardHub() {
  return <DashboardHubView search={Route.useSearch()} />;
}

export function DashboardHubView({
  search,
  fixedDashboard,
}: {
  fixedDashboard?: "admin" | "chat" | "tickets" | "subscriptions" | "telemetry";
  search: ReturnType<typeof normalizePlatformDashboardSearch> & {
    dashboard?: "chat" | "admin" | "tickets" | "subscriptions" | "telemetry";
  };
}) {
  const user = useSession((s) => s.user);
  const navigate = useNavigate();
  const entitlements = useTenantEntitlements();
  const modules = tenantModules(
    entitlements.data?.features,
    Boolean(entitlements.data) && !entitlements.isError,
  );
  const permitted = dashboardAccess(user, modules);
  const {
    admin: adminAllowed,
    chat: chatAllowed,
    tickets: ticketsAllowed,
    subscriptions: subscriptionsAllowed,
    telemetry: telemetryAllowed,
  } = permitted;
  const active = fixedDashboard
    ? permitted[fixedDashboard]
      ? fixedDashboard
      : null
    : search.dashboard
      ? permitted[search.dashboard]
        ? search.dashboard
        : null
      : firstAllowedDashboard(permitted);
  const dashboardTabsRef = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const strip = dashboardTabsRef.current;
    const selected = strip?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    if (!strip || !selected) return;
    const bounds = strip.getBoundingClientRect();
    const tab = selected.getBoundingClientRect();
    // Adjust only this horizontal strip, never the page's vertical position.
    if (tab.right > bounds.right) strip.scrollLeft += tab.right - bounds.right;
    else if (tab.left < bounds.left) strip.scrollLeft -= bounds.left - tab.left;
  }, [active, adminAllowed, chatAllowed, ticketsAllowed, subscriptionsAllowed, telemetryAllowed]);
  const showDashboardTabs = Object.values(permitted).filter(Boolean).length > 1;
  const navigation = showDashboardTabs ? (
    <div
      ref={dashboardTabsRef}
      role="tablist"
      aria-label="Dashboards"
      className="mb-3 flex gap-2 overflow-x-auto border-b border-border"
    >
      {adminAllowed && (
        <button
          type="button"
          role="tab"
          aria-selected={active === "admin"}
          aria-controls="dashboard-admin"
          id="tab-dashboard-admin"
          className="-mb-px border-b-2 border-transparent px-4 py-3 text-sm text-muted-foreground transition-colors hover:text-foreground aria-selected:border-primary aria-selected:text-primary"
          onClick={() => void navigate({ to: "/dashboard-admin", search: {} })}
        >
          Admin
        </button>
      )}
      {chatAllowed && (
        <button
          type="button"
          role="tab"
          aria-selected={active === "chat"}
          aria-controls="dashboard-chat"
          id="tab-dashboard-chat"
          className="-mb-px border-b-2 border-transparent px-4 py-3 text-sm text-muted-foreground transition-colors hover:text-foreground aria-selected:border-primary aria-selected:text-primary"
          onClick={() => void navigate({ to: "/dashboard-chat", search: {} })}
        >
          Chat
        </button>
      )}
      {ticketsAllowed && (
        <button
          type="button"
          role="tab"
          aria-selected={active === "tickets"}
          aria-controls="dashboard-tickets"
          id="tab-dashboard-tickets"
          className="-mb-px border-b-2 border-transparent px-4 py-3 text-sm text-muted-foreground transition-colors hover:text-foreground aria-selected:border-primary aria-selected:text-primary"
          onClick={() => void navigate({ to: "/dashboard-chamados", search: {} })}
        >
          Chamados
        </button>
      )}
      {telemetryAllowed && (
        <button
          type="button"
          role="tab"
          aria-selected={active === "telemetry"}
          aria-controls="dashboard-telemetry"
          id="tab-dashboard-telemetry"
          className="-mb-px border-b-2 border-transparent px-4 py-3 text-sm text-muted-foreground aria-selected:border-primary aria-selected:text-primary"
          onClick={() => void navigate({ to: "/dashboard-telemetria", search: {} })}
        >
          Telemetria
        </button>
      )}
      {subscriptionsAllowed && (
        <button
          type="button"
          role="tab"
          aria-selected={active === "subscriptions"}
          aria-controls="dashboard-subscriptions"
          id="tab-dashboard-subscriptions"
          className="-mb-px border-b-2 border-transparent px-4 py-3 text-sm text-muted-foreground transition-colors hover:text-foreground aria-selected:border-primary aria-selected:text-primary"
          onClick={() => void navigate({ to: "/dashboard-assinaturas", search: {} })}
        >
          Assinaturas
        </button>
      )}
    </div>
  ) : null;
  return (
    <AppShell>
      {entitlements.isPending ? (
        <p className="p-6" role="status">
          Carregando dashboards...
        </p>
      ) : entitlements.isError ? (
        <p className="p-6" role="alert">
          Não foi possível carregar os módulos disponíveis. Tente novamente.
        </p>
      ) : active === "telemetry" && telemetryAllowed ? (
        <section
          role="tabpanel"
          id="dashboard-telemetry"
          aria-labelledby={showDashboardTabs ? "tab-dashboard-telemetry" : undefined}
        >
          <TelemetryDashboard navigation={navigation} />
        </section>
      ) : active === "admin" && adminAllowed ? (
        <section
          role="tabpanel"
          id="dashboard-admin"
          aria-labelledby={showDashboardTabs ? "tab-dashboard-admin" : undefined}
        >
          <CentralDashboard
            navigation={navigation}
            search={search}
            onSearch={(filters) =>
              void navigate({ to: "/dashboard-admin", search: filters, replace: true })
            }
          />
        </section>
      ) : active === "subscriptions" && subscriptionsAllowed ? (
        <section
          role="tabpanel"
          id="dashboard-subscriptions"
          aria-labelledby={showDashboardTabs ? "tab-dashboard-subscriptions" : undefined}
        >
          <SubscriptionsDashboard navigation={navigation} />
        </section>
      ) : active === "tickets" && ticketsAllowed ? (
        <section
          role="tabpanel"
          id="dashboard-tickets"
          aria-labelledby={showDashboardTabs ? "tab-dashboard-tickets" : undefined}
        >
          <TicketsDashboard navigation={navigation} />
        </section>
      ) : active === "chat" && chatAllowed ? (
        <section
          role="tabpanel"
          id="dashboard-chat"
          aria-labelledby={showDashboardTabs ? "tab-dashboard-chat" : undefined}
        >
          <Dashboard navigation={navigation} />
        </section>
      ) : (
        <p className="p-6">
          {fixedDashboard || search.dashboard
            ? "Seu perfil não possui acesso a este dashboard."
            : "Seu perfil não possui acesso a nenhum dashboard disponível."}
        </p>
      )}
    </AppShell>
  );
}

const DASHBOARD_PERIODS = new Set([
  "today",
  "yesterday",
  "week",
  "previous_week",
  "month",
  "previous_month",
  "year",
  "previous_year",
  "7d",
  "30d",
  "custom",
]);

function defaultDashboardFilters(): OperationalReportFilters {
  return {
    ...DEFAULT_OPERATIONAL_FILTERS,
    period: "today",
    ...datesForOperationalPeriod("today"),
  };
}

function loadDashboardFilters(storageKey: string): OperationalReportFilters {
  const fallback = defaultDashboardFilters();
  if (typeof window === "undefined") return fallback;

  try {
    const stored = window.localStorage.getItem(storageKey);
    if (!stored) return fallback;
    const parsed: unknown = JSON.parse(stored);
    if (!parsed || typeof parsed !== "object") return fallback;
    const filters = parsed as Record<string, unknown>;
    if (typeof filters.period !== "string" || !DASHBOARD_PERIODS.has(filters.period)) {
      return fallback;
    }
    return {
      period: filters.period as OperationalReportFilters["period"],
      ...(typeof filters.q === "string" ? { q: filters.q } : {}),
      ...(typeof filters.departmentId === "string" ? { departmentId: filters.departmentId } : {}),
      ...(typeof filters.customerId === "string" ? { customerId: filters.customerId } : {}),
      ...(typeof filters.connectionId === "string" ? { connectionId: filters.connectionId } : {}),
      ...(filters.period === "today"
        ? datesForOperationalPeriod("today")
        : {
            ...(typeof filters.start === "string" ? { start: filters.start } : {}),
            ...(typeof filters.end === "string" ? { end: filters.end } : {}),
          }),
    };
  } catch {
    return fallback;
  }
}

export function Dashboard({ navigation }: { navigation?: React.ReactNode } = {}) {
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const queryClient = useQueryClient();
  const user = useSession((state) => state.user);
  const recentNavigationRequest = React.useRef(0);
  const recentNavigationScope = React.useRef("");
  const currentRecentScope = `${user?.id ?? ""}:${user?.empresaId ?? ""}`;
  if (recentNavigationScope.current !== currentRecentScope) {
    recentNavigationScope.current = currentRecentScope;
    recentNavigationRequest.current += 1;
  }
  React.useEffect(
    () => () => {
      recentNavigationRequest.current += 1;
    },
    [],
  );
  const canCreateDashboard =
    user?.role === "admin" ||
    user?.role === "super_admin" ||
    user?.permissions?.includes("dashboard.create");
  const canUpdateDashboard =
    user?.role === "admin" ||
    user?.role === "super_admin" ||
    user?.permissions?.includes("dashboard.update");
  const canDeleteDashboard =
    user?.role === "admin" ||
    user?.role === "super_admin" ||
    user?.permissions?.includes("dashboard.delete");
  const canReadAdditionalFields =
    user?.role === "admin" ||
    user?.role === "super_admin" ||
    user?.permissions?.includes("contacts.additional_fields.read");
  const canEditDashboard = canCreateDashboard || canUpdateDashboard || canDeleteDashboard;
  const filtersStorageKey = `trixus.dashboard.filters.${user?.id ?? "anonymous"}`;
  const [editingDashboard, setEditingDashboard] = React.useState(false);
  const [previewComponent, setPreviewComponent] = React.useState<DashboardComponentConfig | null>(
    null,
  );
  const [dashboardComponents, setDashboardComponents] = React.useState<DashboardComponentConfig[]>(
    () => DEFAULT_DASHBOARD_COMPONENTS.map((component) => ({ ...component })),
  );
  const dashboardConfigurationQuery = useQuery({
    queryKey: ["operations", "dashboard", "configuration"],
    queryFn: operationsApi.dashboardConfiguration,
  });
  React.useEffect(() => {
    if (!dashboardConfigurationQuery.isSuccess) return;
    setDashboardComponents(
      parseDashboardPreferences(dashboardConfigurationQuery.data.configuration),
    );
  }, [dashboardConfigurationQuery.data, dashboardConfigurationQuery.isSuccess]);
  const saveDashboardMutation = useMutation({
    mutationFn: (components: DashboardComponentConfig[]) =>
      operationsApi.updateDashboardConfiguration({
        version: 2,
        nativeRevision: DASHBOARD_NATIVE_REVISION,
        components,
      }),
    onSuccess: (result) => {
      queryClient.setQueryData(["operations", "dashboard", "configuration"], result);
    },
    onError: () => {
      toast.error("Não foi possível salvar a configuração compartilhada do Dashboard.");
      void dashboardConfigurationQuery.refetch();
    },
  });
  const updateDashboardComponents = React.useCallback(
    (components: DashboardComponentConfig[]) => {
      setDashboardComponents(components);
      saveDashboardMutation.mutate(components);
    },
    [saveDashboardMutation],
  );
  const [filters, setFilters] = React.useState<OperationalReportFilters>(() =>
    loadDashboardFilters(filtersStorageKey),
  );
  React.useEffect(() => {
    setFilters(loadDashboardFilters(filtersStorageKey));
  }, [filtersStorageKey]);
  React.useEffect(() => {
    window.localStorage.setItem(filtersStorageKey, JSON.stringify(filters));
  }, [filters, filtersStorageKey]);
  const query = useQuery({
    queryKey: ["operations", "dashboard", filters],
    queryFn: () => operationsApi.dashboard(filters),
    refetchInterval: 30_000,
  });
  const customFieldsQuery = useQuery({
    queryKey: ["trixus", "contact-custom-fields"],
    queryFn: crmApi.listContactCustomFields,
    enabled: !!canEditDashboard && !!canReadAdditionalFields,
  });
  const remoteComponentGroups = [
    ...new Set([
      ...dashboardComponents
        .filter(requiresRemoteDashboardData)
        .map((component) => component.groupBy),
      ...(previewComponent && requiresRemoteDashboardData(previewComponent)
        ? [previewComponent.groupBy]
        : []),
    ]),
  ];
  const remoteComponentQueries = useQueries({
    queries: remoteComponentGroups.map((groupBy) => ({
      queryKey: ["operations", "dashboard", "component-data", filters, groupBy],
      queryFn: () => operationsApi.dashboardComponentData({ ...filters, groupBy }),
    })),
  });
  const remoteDataByGroup = new Map(
    remoteComponentGroups.map((groupBy, index) => [
      groupBy,
      remoteComponentQueries[index]?.data?.items ?? [],
    ]),
  );
  const [drillSelection, setDrillSelection] = React.useState<{
    groupBy: string;
    segment: string;
    title: string;
    page: number;
    componentId: string;
    inline: boolean;
  } | null>(null);
  const canDrill =
    user?.roleKey === "tenant_admin" || user?.permissions?.includes("conversations.read");
  const drillQuery = useDashboardDrillPages({
    queryKey: [
      "operations",
      "dashboard",
      "drill",
      user?.empresaId,
      user?.id,
      user?.roleKey,
      user?.permissions,
      filters,
      drillSelection,
    ],
    queryFn: ({ page }) =>
      operationsApi.dashboardDrillDown({
        ...filters,
        groupBy: drillSelection!.groupBy,
        segment: drillSelection!.segment,
        page,
      }),
    enabled: !!drillSelection && !!canDrill,
  });
  React.useEffect(() => {
    setDrillSelection(null);
  }, [user?.empresaId, user?.id, user?.roleKey, canDrill]);
  const data = query.data;
  const manualRefresh = useManualRefresh(
    "Não foi possível atualizar o dashboard. Tente novamente.",
  );
  const refreshing = manualRefresh.refreshing;
  const loadingCards = query.isLoading;
  const kpis = data?.kpis ?? {};
  const queuePrefs = useQueuePrefs();

  React.useEffect(
    () =>
      onRealtimeEvent((event) => {
        if (
          event.event.startsWith("message.") ||
          event.event.startsWith("conversation.") ||
          event.event === "contact.updated" ||
          event.event === "contact.tags.updated"
        ) {
          queryClient.invalidateQueries({ queryKey: ["operations", "dashboard"] });
        }
      }),
    [queryClient],
  );

  const statusSerie = [
    { id: "ABERTA", nome: "Abertas", total: kpiValue(kpis.conversasAbertas) },
    { id: "EM_ANDAMENTO", nome: "Em atendimento", total: kpiValue(kpis.conversasEmAtendimento) },
    { id: "AGUARDANDO", nome: "Aguardando", total: kpiValue(kpis.conversasAguardando) },
    { id: "FECHADA", nome: "Encerradas", total: kpiValue(kpis.conversasEncerradas) },
  ];
  const recent = (data?.recent ?? [])
    .filter((conversation) => Boolean(conversation.protocolo?.trim()))
    .slice(0, 10);
  const queueKpiById: Record<QueueId, [keyof typeof kpis, keyof typeof kpis]> = {
    ativas: ["contadorAtivasAtuais", "filaAtivas"],
    standby: ["contadorStandbyAtual", "filaStandby"],
    fila: ["contadorFilaAtual", "filaFila"],
    leads: ["contadorLeadsAtuais", "filaLeads"],
  };
  const queueIconById: Record<QueueId, React.ComponentType<{ className?: string }>> = {
    ativas: Play,
    standby: PauseCircle,
    fila: Clock,
    leads: UserPlus,
  };
  const queueIconColor = {
    ...QUEUE_ICON_COLOR,
    fila: "text-amber-500",
    leads: "text-violet-800 dark:text-violet-400",
  };
  const queueCards = queuePrefs
    .filter((queue) => queue.enabled)
    .map((queue) => ({
      id: queue.id,
      label: queue.label,
      value: kpiValue(kpis[queueKpiById[queue.id][0]] ?? kpis[queueKpiById[queue.id][1]]),
      Icon: queueIconById[queue.id],
    }));
  // Closed records follow the selected period; current queues remain live snapshots.
  const closedConversations = kpiValue(kpis.conversasEncerradas);
  const totalConversations =
    (["ativas", "standby", "fila", "leads"] as const).reduce(
      (total, id) => total + kpiValue(kpis[queueKpiById[id][0]] ?? kpis[queueKpiById[id][1]]),
      0,
    ) + closedConversations;
  const messageTraffic = data?.charts.messagesByHour ?? [];
  const messageTrafficTotals = messageTraffic.reduce(
    (totals, item) => ({
      recebidas: totals.recebidas + item.recebidas,
      enviadas: totals.enviadas + item.enviadas,
    }),
    { recebidas: 0, enviadas: 0 },
  );
  const totalMessages = messageTrafficTotals.recebidas + messageTrafficTotals.enviadas;
  const visibleComponents = dashboardComponents.filter((component) => component.visible);
  const resolveDashboardData = (component: DashboardComponentConfig): DashboardVisualDatum[] => {
    if (component.dataSource === "records") {
      if (component.groupBy === "queue" && component.visualization !== "cards") {
        return chatDistributionData({
          ...Object.fromEntries(
            (["ativas", "standby", "fila", "leads"] as const).map((id) => [
              id,
              kpiValue(kpis[queueKpiById[id][0]] ?? kpis[queueKpiById[id][1]]),
            ]),
          ),
          fechadas: closedConversations,
        });
      }
      if (component.groupBy === "ticketRequesterContact") {
        return remoteDataByGroup.get(component.groupBy) ?? [];
      }
      return [
        ...queueCards.map((queue) => ({ nome: queue.label, total: queue.value })),
        { nome: "Fechadas", total: closedConversations },
        { nome: "Total", total: totalConversations },
      ];
    }
    if (component.dataSource === "messages") {
      if (component.groupBy === "direction") {
        return [
          { nome: "Recebidas", total: messageTrafficTotals.recebidas, cor: "#2563eb" },
          { nome: "Enviadas", total: messageTrafficTotals.enviadas, cor: "#dc2626" },
          { nome: "Total", total: totalMessages, cor: "#94a3b8" },
        ];
      }
      return messageTraffic.map((item) => ({ nome: item.hora, total: item.total }));
    }
    if (component.dataSource === "conversations") {
      if (component.groupBy === "conversationContact") {
        return (remoteDataByGroup.get(component.groupBy) ?? []).slice(0, 20);
      }
      const chartByGroup: Record<string, DashboardVisualDatum[]> = {
        status: statusSerie,
        connection: data?.charts.byConnection ?? [],
        customer: data?.charts.byCustomer ?? [],
        department: data?.charts.byDepartment ?? [],
        tag: data?.charts.byTag ?? [],
        agent: data?.charts.byAgent ?? [],
      };
      return chartByGroup[component.groupBy] ?? [];
    }
    if (component.dataSource === "activity") {
      return recent.slice(0, 20).map((conversation) => ({
        nome: conversation.contact?.nome ?? "Contato",
        total: 1,
      }));
    }
    if (component.dataSource === "contacts") {
      return remoteDataByGroup.get(component.groupBy) ?? [];
    }
    return [];
  };

  const renderDrillDetails = () =>
    !canDrill ? (
      <p role="alert">Acesso ao detalhamento indisponível.</p>
    ) : (
      <>
        {drillQuery.isLoading ? (
          <p>Carregando…</p>
        ) : drillQuery.isError ? (
          <p role="alert">Não foi possível carregar o detalhamento.</p>
        ) : (
          <>
            <p className="mb-3 text-xs text-muted-foreground">
              {drillQuery.data?.total ?? 0}
              {" conversas"}
            </p>
            <DashboardDrillScroll {...drillQuery}>
              <ul className="divide-y divide-border">
                {drillQuery.data?.items.map((conversation, index, items) => (
                  <React.Fragment key={conversation.id}>
                    {!conversation.protocolo?.trim() &&
                      (index === 0 || !!items[index - 1].protocolo?.trim()) && (
                        <li className="border-y border-border bg-surface-1 px-2 py-1.5 text-xs font-medium text-muted-foreground">
                          Conversas sem protocolo
                        </li>
                      )}
                    <li className="py-2 text-sm">
                      <Link
                        {...recentConversationDestination(conversation)}
                        onClick={(event) => {
                          if (
                            event.button !== 0 ||
                            event.metaKey ||
                            event.ctrlKey ||
                            event.shiftKey ||
                            event.altKey
                          )
                            return;
                          event.preventDefault();
                          const request = ++recentNavigationRequest.current;
                          const scope = recentNavigationScope.current;
                          void resolveRecentConversationDestination(
                            conversation,
                            conversationApi.get,
                          ).then((destination) => {
                            if (
                              request !== recentNavigationRequest.current ||
                              scope !== recentNavigationScope.current
                            )
                              return;
                            if (destination.to === "/chat/$conversationId")
                              setInboxTab(recentConversationTab(conversation));
                            void navigate(destination);
                          });
                        }}
                        className="text-primary hover:underline underline-offset-2"
                      >
                        {conversation.protocolo?.trim()
                          ? `#${conversation.protocolo}`
                          : "Sem protocolo"}
                      </Link>
                      {" · "}
                      {conversation.contact?.nome ?? "Contato"}
                    </li>
                  </React.Fragment>
                ))}
              </ul>
            </DashboardDrillScroll>
          </>
        )}
      </>
    );

  return (
    <>
      <PageContainer className="chat-dashboard-mobile-values max-w-none">
        <SectionHeader
          title="Dashboards"
          unwrapTitle
          actions={
            <div className="flex gap-2">
              <RefreshButton
                refresh={manualRefresh}
                fetching={query.isFetching}
                onRefresh={() =>
                  Promise.all([
                    query.refetch({ throwOnError: true }),
                    ...remoteComponentQueries.map((component) =>
                      component.refetch({ throwOnError: true }),
                    ),
                  ])
                }
              />
              {canEditDashboard && (
                <DashboardSettingsButton onClick={() => setEditingDashboard(true)} />
              )}
            </div>
          }
        />

        {navigation}
        <DashboardFiltersBar
          value={filters}
          onChange={(patch) => setFilters((current) => ({ ...current, ...patch }))}
          onClear={() => setFilters(defaultDashboardFilters())}
        />

        <RefreshContent refreshing={refreshing}>
          {loadingCards ? (
            <DashboardGrid role="status" aria-live="polite" aria-busy="true">
              <span className="sr-only">Carregando indicadores do dashboard...</span>
              {visibleComponents.map((component) => (
                <div
                  key={component.id}
                  className={dashboardColumnClass(component.columns)}
                  data-dashboard-columns={component.columns}
                  data-dashboard-visualization={component.visualization}
                >
                  <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                    {component.title}
                  </p>
                  <Card className="h-64 animate-pulse bg-surface-2">
                    <div className="h-full rounded bg-surface-3" />
                  </Card>
                </div>
              ))}
            </DashboardGrid>
          ) : (
            <DashboardGrid>
              {visibleComponents.map((component) => (
                <div
                  key={component.id}
                  className={dashboardColumnClass(component.columns)}
                  data-dashboard-columns={component.columns}
                  data-dashboard-visualization={component.visualization}
                >
                  <DashboardMaximizeFrame title={component.title}>
                    {component.dataSource === "records" &&
                    component.groupBy === "queue" &&
                    component.visualization === "cards" &&
                    component.valueMode === "count" ? (
                      <>
                        <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                          {component.title}
                        </p>
                        <div
                          data-card-grid
                          data-chat-queue-counters
                          className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-3 xl:grid-cols-6"
                        >
                          {queueCards.map((queue) => {
                            const Icon = queue.Icon;
                            return (
                              <KPI
                                key={queue.id}
                                label={queue.label}
                                value={num(queue.value)}
                                tone="info"
                                icon={<Icon className={`h-6 w-6 ${queueIconColor[queue.id]}`} />}
                              />
                            );
                          })}
                          <KPI
                            label="Fechadas"
                            value={num(closedConversations)}
                            tone="info"
                            icon={<CheckCircle2 className="h-6 w-6 text-blue-600" />}
                          />
                          <KPI
                            label="Total"
                            value={num(totalConversations)}
                            tone="info"
                            icon={
                              <MessagesSquare className="h-6 w-6 text-green-700 dark:text-green-400" />
                            }
                          />
                          <WaitingCustomersCard
                            filters={{
                              connectionId: filters.connectionId,
                              customerId: filters.customerId,
                              departmentId: filters.departmentId,
                            }}
                          />
                        </div>
                      </>
                    ) : component.dataSource === "messages" &&
                      component.groupBy === "hour" &&
                      component.visualization === "line" &&
                      component.valueMode === "count" ? (
                      <MessageTrafficWidget
                        title={component.title}
                        data={messageTraffic}
                        contactsTotal={data?.charts.messageContactsTotal ?? 0}
                        columns={component.columns}
                        isMobile={isMobile}
                        labelAngle={component.labelAngle ?? MESSAGE_TRAFFIC_LABEL_ANGLE}
                      />
                    ) : component.dataSource === "activity" &&
                      component.groupBy === "recent" &&
                      component.visualization === "table" &&
                      component.valueMode === "count" ? (
                      <Card className="h-full">
                        <div className="mb-3">
                          <p className="text-xs uppercase tracking-widest text-muted-foreground">
                            {component.title}
                          </p>
                        </div>
                        <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border">
                          {recent.map((conversation) => (
                            <li
                              key={conversation.id}
                              className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-3 py-2 text-sm hover:bg-surface-2"
                            >
                              <Link
                                {...recentConversationDestination(conversation)}
                                onClick={(event) => {
                                  if (
                                    event.button !== 0 ||
                                    event.metaKey ||
                                    event.ctrlKey ||
                                    event.shiftKey ||
                                    event.altKey
                                  )
                                    return;
                                  event.preventDefault();
                                  const request = ++recentNavigationRequest.current;
                                  const scope = recentNavigationScope.current;
                                  void resolveRecentConversationDestination(
                                    conversation,
                                    conversationApi.get,
                                  ).then((destination) => {
                                    if (
                                      request !== recentNavigationRequest.current ||
                                      scope !== recentNavigationScope.current
                                    )
                                      return;
                                    if (destination.to === "/chat/$conversationId")
                                      setInboxTab(recentConversationTab(conversation));
                                    void navigate(destination);
                                  });
                                }}
                                className="shrink-0 font-mono text-xs font-medium text-primary hover:underline"
                                aria-label={`Abrir conversa ${conversation.protocolo ? `protocolo ${conversation.protocolo}` : "sem protocolo"}`}
                              >
                                <span className="shrink-0 font-mono text-xs font-medium text-primary">
                                  {conversation.protocolo
                                    ? `#${conversation.protocolo}`
                                    : "Sem protocolo"}
                                </span>
                              </Link>
                              <span
                                className="min-w-0 truncate font-medium"
                                title={conversation.contact?.nome ?? "Contato"}
                              >
                                {shortRecentContactName(conversation.contact?.nome ?? "Contato")}
                              </span>
                              <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                                há {relativeTime(new Date(conversation.last_message_at).getTime())}
                              </span>
                            </li>
                          ))}
                          {recent.length === 0 && (
                            <li className="px-3 py-6 text-center text-xs text-muted-foreground">
                              Nenhuma atividade operacional encontrada.
                            </li>
                          )}
                        </ul>
                      </Card>
                    ) : (
                      <DashboardComponentRenderer
                        title={component.title}
                        visualization={component.visualization}
                        columns={component.columns}
                        valueMode={component.valueMode}
                        labelAngle={component.labelAngle}
                        autoLabelAngle={usesAutomaticDashboardLabelAngle(component)}
                        showLegendCounts={
                          component.dataSource === "records" && component.groupBy === "queue"
                        }
                        data={resolveDashboardData(component)}
                        onDrillDown={
                          canDrill &&
                          component.dataSource === "records" &&
                          component.groupBy === "queue" &&
                          component.visualization !== "cards"
                            ? (item) => {
                                if (item.id === "fechadas") {
                                  void navigate({
                                    to: "/chat/historico-conversas",
                                    search: { conversationId: undefined },
                                  });
                                  return;
                                }
                                if (
                                  item.id &&
                                  ["ativas", "standby", "fila", "leads"].includes(item.id)
                                )
                                  void navigate({
                                    to: "/chat",
                                    search: {
                                      locate: item.id as "ativas" | "standby" | "fila" | "leads",
                                    },
                                  });
                              }
                            : canDrill &&
                                component.dataSource === "conversations" &&
                                component.visualization !== "cards" &&
                                component.visualization !== "line" &&
                                component.groupBy !== "recent"
                              ? (item, context) => {
                                  if (item.id)
                                    setDrillSelection({
                                      groupBy: component.groupBy,
                                      segment: item.id,
                                      title: `${component.title} — ${item.nome}`,
                                      page: 1,
                                      componentId: component.id,
                                      inline: !!context?.maximized,
                                    });
                                }
                              : undefined
                        }
                        drillDown={
                          drillSelection?.inline && drillSelection.componentId === component.id ? (
                            <>
                              <div className="mb-4 flex items-center gap-3 pr-12">
                                <Button variant="outline" onClick={() => setDrillSelection(null)}>
                                  Voltar ao gráfico
                                </Button>
                                <h2 className="text-sm font-medium">{drillSelection.title}</h2>
                              </div>
                              {renderDrillDetails()}
                            </>
                          ) : undefined
                        }
                        onDrillDownClose={() => setDrillSelection(null)}
                        contactRanking={
                          component.dataSource === "conversations" &&
                          component.groupBy === "conversationContact"
                        }
                        preserveOrder={
                          component.dataSource === "activity" ||
                          (component.dataSource === "records" && component.groupBy === "queue") ||
                          (component.dataSource === "conversations" &&
                            component.groupBy === "conversationContact")
                        }
                        preserveAllItems={
                          component.dataSource === "conversations" &&
                          component.groupBy === "conversationContact"
                        }
                      />
                    )}
                  </DashboardMaximizeFrame>
                </div>
              ))}
              {visibleComponents.length === 0 && (
                <Card className="col-span-full">
                  <p className="py-8 text-center text-sm text-muted-foreground">
                    Nenhum componente visível. Use “Config. Dashboard” para configurar a tela.
                  </p>
                </Card>
              )}
            </DashboardGrid>
          )}
        </RefreshContent>
        <Modal
          open={!!drillSelection && !drillSelection.inline}
          onClose={() => setDrillSelection(null)}
          title={drillSelection?.title ?? "Detalhamento"}
          size="lg"
          className="!max-h-[70dvh] [&>div:nth-child(2)]:flex [&>div:nth-child(2)]:flex-col [&>div:nth-child(2)]:overflow-hidden [&_[role=region]]:min-h-0"
        >
          {renderDrillDetails()}
        </Modal>
        <DashboardEditorModal
          title="Config. Dashboard - Chat"
          open={editingDashboard}
          components={dashboardComponents}
          customFields={(customFieldsQuery.data ?? []).map((field) => ({
            id: field.id,
            label: field.label,
          }))}
          resolveData={resolveDashboardData}
          renderPreview={(component) =>
            component.dataSource === "conversations" &&
            component.groupBy === "conversationContact" ? (
              <DashboardComponentRenderer
                title={component.title}
                visualization={component.visualization}
                columns={component.columns}
                valueMode={component.valueMode}
                labelAngle={component.labelAngle}
                autoLabelAngle={usesAutomaticDashboardLabelAngle(component)}
                data={resolveDashboardData(component)}
                fillAvailableHeight
                indicatorColumns={2}
                contactRanking
                preserveOrder
                preserveAllItems
              />
            ) : component.dataSource === "messages" &&
              component.groupBy === "hour" &&
              component.visualization === "line" &&
              component.valueMode === "count" ? (
              <MessageTrafficWidget
                title={component.title}
                data={messageTraffic}
                contactsTotal={data?.charts.messageContactsTotal ?? 0}
                columns={component.columns}
                isMobile={isMobile}
                labelAngle={component.labelAngle ?? MESSAGE_TRAFFIC_LABEL_ANGLE}
              />
            ) : undefined
          }
          onPreviewConfigChange={setPreviewComponent}
          canCreate={canCreateDashboard}
          canUpdate={canUpdateDashboard}
          canDelete={canDeleteDashboard}
          onChange={updateDashboardComponents}
          onClose={() => setEditingDashboard(false)}
        />
      </PageContainer>
    </>
  );
}

function kpiValue(kpi: { value: number | null } | undefined) {
  return kpi?.value ?? 0;
}

function requiresRemoteDashboardData(component: DashboardComponentConfig) {
  return (
    component.dataSource === "contacts" ||
    component.groupBy === "ticketRequesterContact" ||
    (component.dataSource === "conversations" && component.groupBy === "conversationContact")
  );
}

function shortRecentContactName(name: string) {
  const characters = Array.from(name);
  return characters.length > 20 ? `${characters.slice(0, 19).join("")}…` : name;
}
