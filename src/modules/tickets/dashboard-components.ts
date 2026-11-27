import type { DashboardComponentConfig, DashboardGroupingOption } from "@/lib/dashboard-components";
import type { DashboardVisualDatum } from "@/lib/dashboard-visual-data";
import type { ApiTicketDashboard } from "@/lib/trixus-api";
import { TICKET_DASHBOARD_WIDGET_DEFINITIONS, ticketDashboardMetrics } from "./dashboard-model";
export const TICKET_NATIVE_IDS = new Set(
  TICKET_DASHBOARD_WIDGET_DEFINITIONS.map((item) => item.id),
);
export function defaultTicketComponents(
  widgets: Record<string, boolean> = {},
): DashboardComponentConfig[] {
  return TICKET_DASHBOARD_WIDGET_DEFINITIONS.map((item) => ({
    id: item.id,
    title: item.label,
    visible: widgets[item.id] !== false,
    dataSource: "records",
    groupBy: item.id,
    columns: item.id === "recent" ? 4 : ["byStatus", "byCategory"].includes(item.id) ? 2 : 1,
    visualization:
      item.id === "recent"
        ? "table"
        : item.id === "completion"
          ? "gauge"
          : ["byStatus", "byCategory"].includes(item.id)
            ? "bars"
            : "cards",
    valueMode: item.id === "completion" ? "percentage" : "count",
  }));
}
export const ticketGroupingOptions = (): DashboardGroupingOption[] =>
  TICKET_DASHBOARD_WIDGET_DEFINITIONS.map((item) => ({
    value: item.id,
    label: item.label,
    section: "native",
  }));
export function ticketComponentData(
  config: DashboardComponentConfig,
  data: ApiTicketDashboard | undefined,
): DashboardVisualDatum[] {
  if (!data) return [];
  const dev = data.categories.find((category) => category.category === "DEV") ?? {
    total: 0,
    counts: {} as never,
  };
  const m = ticketDashboardMetrics(data.summary, dev);
  if (config.groupBy === "byStatus")
    return [
      ["open", "Abertos", m.open],
      ["inProgress", "Em atendimento", m.inProgress],
      ["awaitingApproval", "Aguardando aprovação", m.awaitingApproval],
      ["awaitingValidation", "Aguardando validação", m.awaitingValidation],
      ["completed", "Concluídos", m.completed],
      ["rejected", "Reprovados", m.rejected],
      ["canceled", "Cancelados", m.canceled],
    ].map(([id, nome, total]) => ({ id: String(id), nome: String(nome), total: Number(total) }));
  if (config.groupBy === "byCategory")
    return data.categories.map((category) => ({
      id: category.category,
      nome: (
        {
          SUPORTE: "Suporte",
          DEV: "DEV",
          FINANCEIRO: "Financeiro",
          OPERACIONAL: "Operacional",
        } as const
      )[category.category],
      total: category.total,
    }));
  if (config.groupBy === "completion")
    return [
      { id: "completed", nome: "Concluídos", total: m.completed },
      { id: "remaining", nome: "Demais", total: Math.max(0, m.total - m.completed) },
    ];
  if (config.groupBy === "recent")
    return data.recent.items.map((item) => ({ nome: item.protocol, total: 1 }));
  const value = m[config.groupBy as keyof typeof m];
  return typeof value === "number" ? [{ nome: config.title, total: value }] : [];
}
export function ticketWidgetsFromComponents(components: DashboardComponentConfig[]) {
  return Object.fromEntries(
    TICKET_DASHBOARD_WIDGET_DEFINITIONS.map((item) => [
      item.id,
      components.some((component) => component.visible && component.groupBy === item.id),
    ]),
  );
}
