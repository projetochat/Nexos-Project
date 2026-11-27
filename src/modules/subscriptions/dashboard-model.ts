import type { DashboardComponentConfig, DashboardGroupingOption } from "@/lib/dashboard-components";
import type { DashboardVisualDatum } from "@/lib/dashboard-visual-data";
export type SubscriptionDashboardData = {
  drillDownSupported?: boolean;
  filters?: {
    products?: Array<{ id: string; name: string }>;
    plans: Array<{ id: string; name: string; currency: string }>;
  };
  currency: string;
  period: string;
  referenceBasis: "competencia";
  productsActive: number;
  plansActive: number;
  contractsActive: number;
  contractsByStatus: { status: string; total: number }[];
  invoicesByStatus: { status: string; total: number }[];
  totals: {
    invoicedCents: number;
    paidCents: number;
    outstandingCents: number;
    overdueCents: number;
  };
};
export const SUBSCRIPTION_WIDGETS = [
  { id: "productsActive", label: "Produtos ativos" },
  { id: "plansActive", label: "Planos ativos" },
  { id: "contractsActive", label: "Contratos ativos" },
  { id: "invoiced", label: "Faturado na competência" },
  { id: "paid", label: "Baixas das faturas" },
  { id: "outstanding", label: "Saldo em aberto" },
  { id: "overdue", label: "Saldo vencido" },
  { id: "invoicesStatus", label: "Faturas por situação" },
  { id: "contractsStatus", label: "Contratos por situação" },
];
export const SUBSCRIPTION_NATIVE_IDS = new Set(SUBSCRIPTION_WIDGETS.map((item) => item.id));
export function defaultSubscriptionComponents(): DashboardComponentConfig[] {
  return SUBSCRIPTION_WIDGETS.map((item) => ({
    id: item.id,
    title: item.label,
    visible: true,
    dataSource: "records",
    groupBy: item.id,
    visualization: item.id.endsWith("Status") ? "bars" : "cards",
    columns: item.id.endsWith("Status") ? 2 : 1,
    valueMode: "count",
  }));
}
export const subscriptionGroupingOptions = (): DashboardGroupingOption[] =>
  SUBSCRIPTION_WIDGETS.map((item) => ({ value: item.id, label: item.label, section: "native" }));
export function subscriptionComponentData(
  config: DashboardComponentConfig,
  data: SubscriptionDashboardData | undefined,
): DashboardVisualDatum[] {
  if (!data) return [];
  if (config.groupBy === "invoicesStatus")
    return data.invoicesByStatus.map((row) => ({
      id: row.status,
      nome:
        ({ OPEN: "Em aberto", PAID: "Baixadas", VOID: "Anuladas" } as Record<string, string>)[
          row.status
        ] ?? row.status,
      total: row.total,
    }));
  if (config.groupBy === "contractsStatus")
    return data.contractsByStatus.map((row) => ({
      id: row.status,
      nome:
        ({ ACTIVE: "Ativos", CANCELLED: "Cancelados" } as Record<string, string>)[row.status] ??
        row.status,
      total: row.total,
    }));
  const money = (
    {
      invoiced: "invoicedCents",
      paid: "paidCents",
      outstanding: "outstandingCents",
      overdue: "overdueCents",
    } as const
  )[config.groupBy as "invoiced" | "paid" | "outstanding" | "overdue"];
  const total = money
    ? data.totals[money] / 100
    : data[config.groupBy as "productsActive" | "plansActive" | "contractsActive"];
  return typeof total === "number" ? [{ nome: config.title, total }] : [];
}
export function subscriptionMoneyMetric(group: string) {
  return ["invoiced", "paid", "outstanding", "overdue"].includes(group);
}
