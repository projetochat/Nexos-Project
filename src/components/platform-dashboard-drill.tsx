import { DashboardDrillScroll } from "@/components/trixus-library/dashboard-drill-scroll";
import { useDashboardDrillPages } from "@/hooks/use-dashboard-drill-pages";
import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, Card, Modal } from "@/components/trixus-library";
import { useDashboardMaximized } from "./dashboard-maximized-context";
import { useSession } from "@/lib/session";
import { captureUnifiedSessionRequestGuard } from "@/lib/unified-session-runtime";
import { platformApi } from "@/lib/trixus-api";
import {
  platformDashboardApi,
  type PlatformDashboardFilters,
  type PlatformDashboardResponse,
  type PlatformClientVolumetryCounts,
} from "@/lib/platform-dashboard-api";
import type { DashboardComponentConfig } from "@/lib/dashboard-components";
import type { DashboardComponentRenderer } from "./dashboard-component-renderer";
import type { PlatformClientVolumetryTable } from "./platform-client-volumetry-table";

type Metric = keyof PlatformClientVolumetryCounts;
type Selection = {
  kind: "messages" | "volumetry" | "subscriptions";
  clientId?: string | null;
  metric?: Metric;
  planId?: string;
  title: string;
};
type Handlers = {
  onDrillDown?: React.ComponentProps<typeof DashboardComponentRenderer>["onDrillDown"];
  onMetricSelect?: React.ComponentProps<typeof PlatformClientVolumetryTable>["onMetricSelect"];
  onSubscriptionSelect?: (planId: string, name: string) => void;
};
const metricNames: Record<Metric, string> = {
  logins: "Logins",
  instances: "Instâncias",
  contacts: "Contatos",
  attendants: "Atendentes",
  accessProfiles: "Perfis de Acesso",
  departments: "Departamentos",
  tags: "Etiquetas",
  quickReplies: "Mensagens Rápidas",
  customFields: "Campos Adicionais",
  schedules: "Agendamentos",
  campaigns: "Campanhas",
};

/** Deepens only the Central aggregate already obtainable with its tenant filter. Never opens cross-tenant Chat. */
export function PlatformDashboardDrill({
  config,
  data,
  filters,
  children,
}: {
  config: DashboardComponentConfig;
  data: PlatformDashboardResponse;
  filters?: PlatformDashboardFilters;
  children: (handlers: Handlers) => React.ReactNode;
}) {
  const maximized = useDashboardMaximized();
  const user = useSession((s) => s.user);
  const scope = JSON.stringify([
    user?.empresaId,
    user?.id,
    user?.roleKey,
    user?.permissions,
    filters,
  ]);
  const [selection, setSelection] = React.useState<Selection | null>(null);
  const [leaf, setLeaf] = React.useState<{
    tenantId: string;
    tenantName: string;
    page: number;
  } | null>(null);
  React.useEffect(() => {
    setSelection(null);
    setLeaf(null);
  }, [scope]);
  const enabled =
    user?.permissions?.includes("platform.tenants.read") === true &&
    !!filters &&
    !!data.drillDownSupported &&
    config.visualization !== "cards" &&
    config.visualization !== "line";
  const metadata = useQuery({
    queryKey: ["platform", "dashboard-drill", scope],
    enabled: enabled && !!selection,
    queryFn: async () => {
      const current = captureUnifiedSessionRequestGuard();
      const result = await platformDashboardApi.dashboard({ ...filters!, includeDrillDown: true });
      current();
      if (!result.drillDown) throw new Error("Detalhamento indisponível.");
      return result;
    },
  });
  const canReadSubscriptions = user?.permissions?.includes("platform.subscriptions.read") === true;
  const leafAllowed =
    !!leaf &&
    selection?.kind === "subscriptions" &&
    !!metadata.data?.drillDown?.subscriptionsByTenant.some(
      (row) => row.tenantId === leaf.tenantId && row.planId === selection.planId && row.total > 0,
    );
  const records = useDashboardDrillPages({
    queryKey: ["platform", "dashboard-drill-subscriptions", scope, selection?.planId, leaf],
    enabled: leafAllowed && canReadSubscriptions,
    queryFn: async ({ page }) => {
      const current = captureUnifiedSessionRequestGuard();
      const result = await platformApi.subscriptions({
        tenantId: leaf!.tenantId,
        planId: selection!.planId,
        page,
      });
      current();
      return result;
    },
  });
  const close = () => {
    setSelection(null);
    setLeaf(null);
  };
  const handlers: Handlers = enabled
    ? {
        onDrillDown: (item) => {
          if (!item.id) return;
          if (["clientVolume", "clientPercentage"].includes(config.groupBy))
            setSelection({
              kind: "messages",
              clientId: item.id === "__without_client__" ? null : item.id,
              title: `${config.title} — ${item.nome}`,
            });
          if (config.groupBy === "subscriptions")
            setSelection({
              kind: "subscriptions",
              planId: item.id,
              title: `${config.title} — ${item.nome}`,
            });
        },
        onMetricSelect: (row, metric, label) =>
          setSelection({
            kind: "volumetry",
            clientId: row.clientId,
            metric,
            title: `${row.clientName} — ${label}`,
          }),
        onSubscriptionSelect: (planId, name) =>
          setSelection({ kind: "subscriptions", planId, title: `${config.title} — ${name}` }),
      }
    : {};
  // Do not advertise an action for a heterogeneous sum without a selected metric.
  if (!["clientVolume", "clientPercentage", "subscriptions"].includes(config.groupBy))
    handlers.onDrillDown = undefined;
  const detail = () => {
    if (!enabled || (leaf && !canReadSubscriptions))
      return <p role="alert">Acesso ao detalhamento indisponível.</p>;
    if (metadata.isPending) return <p>Carregando…</p>;
    if (metadata.isError || !metadata.data?.drillDown)
      return <p role="alert">Não foi possível carregar o detalhamento.</p>;
    const info = metadata.data.drillDown;
    if (leaf && selection?.kind === "subscriptions")
      return (
        <>
          <Button variant="outline" onClick={() => setLeaf(null)}>
            Voltar às tenants
          </Button>
          <h3 className="my-3 text-sm font-medium">{leaf.tenantName}</h3>
          {records.isPending ? (
            <p>Carregando…</p>
          ) : records.isError || !records.data ? (
            <p role="alert">Não foi possível carregar as assinaturas.</p>
          ) : (
            <>
              <p className="mb-3 text-xs text-muted-foreground">{records.data.total} assinaturas</p>
              <DashboardDrillScroll {...records}>
                <ul className="divide-y divide-border">
                  {records.data.items.map((row) => (
                    <li key={row.id} className="flex justify-between gap-3 py-2 text-sm">
                      <span>{row.plan?.name ?? row.id}</span>
                      <span>{row.status}</span>
                    </li>
                  ))}
                </ul>
              </DashboardDrillScroll>
            </>
          )}
        </>
      );
    const rows =
      selection?.kind === "messages"
        ? info.messagesByTenant
            .filter((row) => row.clientId === selection.clientId)
            .map((row) => ({ id: row.tenantId, name: row.tenantName, value: row.total }))
        : selection?.kind === "volumetry"
          ? info.volumetryByTenant
              .filter((row) => row.clientId === selection.clientId)
              .map((row) => ({
                id: row.tenantId,
                name: row.tenantName,
                value: selection.metric ? row.counts[selection.metric] : null,
              }))
          : info.subscriptionsByTenant
              .filter((row) => row.planId === selection?.planId)
              .map((row) => ({ id: row.tenantId, name: row.tenantName, value: row.total }));
    const label =
      selection?.kind === "messages"
        ? "Mensagens"
        : selection?.kind === "subscriptions"
          ? "Assinaturas"
          : selection?.metric
            ? metricNames[selection.metric]
            : "Quantidade";
    return (
      <div style={{ maxHeight: "70dvh", overflowY: "auto" }}>
        <table className="w-full text-left text-sm">
          <thead className="border-b border-border text-muted-foreground">
            <tr>
              <th className="py-2 font-medium">Tenant</th>
              <th className="py-2 text-right font-medium">{label}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((row) => (
              <tr key={row.id ?? "without-tenant"}>
                <td className="py-2">
                  {selection?.kind === "subscriptions" &&
                  row.id &&
                  canReadSubscriptions &&
                  (row.value ?? 0) > 0 ? (
                    <button
                      type="button"
                      className="text-left hover:text-primary"
                      onClick={() => setLeaf({ tenantId: row.id!, tenantName: row.name, page: 1 })}
                    >
                      {row.name}
                    </button>
                  ) : (
                    row.name
                  )}
                </td>
                <td className="py-2 text-right tabular-nums">
                  {row.value === null ? "Indisponível" : row.value.toLocaleString("pt-BR")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && (
          <p className="py-4 text-sm text-muted-foreground">Nenhuma tenant neste segmento.</p>
        )}
      </div>
    );
  };
  if (selection && maximized)
    return (
      <Card className="flex h-full min-w-0 flex-col overflow-auto">
        <div className="mb-4 flex items-center gap-3 pr-12">
          <Button variant="outline" onClick={close}>
            Voltar ao gráfico
          </Button>
          <h2 className="text-sm font-medium">{selection.title}</h2>
        </div>
        {detail()}
      </Card>
    );
  return (
    <>
      {children(handlers)}
      <Modal
        open={!!selection}
        onClose={close}
        title={selection?.title ?? "Detalhamento"}
        size="lg"
        className="!max-h-[70dvh] [&>div:nth-child(2)]:flex [&>div:nth-child(2)]:flex-col [&>div:nth-child(2)]:overflow-hidden [&_[role=region]]:min-h-0"
      >
        {detail()}
      </Modal>
    </>
  );
}
