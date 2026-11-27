import type { DashboardComponentConfig } from "@/lib/dashboard-components";
import type { TelemetryDashboardData } from "./api";
export const TELEMETRY_METRICS = [
  ["total", "Total ocorrências"],
  ["new", "Novas ocorrências"],
  ["in_treatment", "Em tratamento"],
  ["awaiting_customer", "Aguardando cliente"],
  ["completed", "Concluídas"],
  ["monitoredCustomers", "Monitorados"],
  ["activeVehicles", "Veículos ativos"],
  ["severity", "Ocorrências por classificação"],
  ["hours", "Ocorrências por hora"],
  ["customers", "Ocorrências por cliente"],
  ["operators", "Atendimento por operador"],
  ["types", "Ocorrências por evento"],
] as const;

export const defaultTelemetryComponents = (): DashboardComponentConfig[] =>
  TELEMETRY_METRICS.map(([id, title], index) => ({
    id,
    title,
    visible: true,
    dataSource: "records",
    groupBy: id,
    columns: index < 7 ? 1 : 2,
    visualization: index < 7 ? "cards" : id === "hours" ? "line" : "bars",
    valueMode: "count",
  }));

export function telemetryComponentData(
  component: DashboardComponentConfig,
  data: TelemetryDashboardData | undefined,
) {
  if (!data) return [];
  const group = component.groupBy;
  if (["severity", "hours", "customers", "operators", "types"].includes(group))
    return (data[group as "severity"] ?? []).map((x) => ({
      ...(group !== "hours" ? { id: x.label } : {}),
      nome:
        group === "severity"
          ? (({ normal: "Normal", alert: "Alerta", urgent: "Urgente" } as Record<string, string>)[
              x.label
            ] ?? x.label)
          : group === "hours"
            ? new Date(x.label + ":00:00Z")
                .toLocaleString("pt-BR", {
                  day: "2-digit",
                  month: "2-digit",
                  hour: "2-digit",
                })
                .replace(/,\s*/u, " ")
            : x.label,
      total: x.total,
    }));
  const total =
    group === "total"
      ? data.total
      : group === "monitoredCustomers"
        ? data.inventory.customers
        : group === "activeVehicles"
          ? data.inventory.vehicles
          : data.statuses[group as keyof typeof data.statuses];
  return total === undefined ? [] : [{ nome: component.title, total }];
}

export function exportTelemetryReport(data: TelemetryDashboardData) {
  const cell = (x: string | number) =>
    '"' +
    String(x)
      .replace(/^[=+\-@\t\r]/, "'$&")
      .replaceAll('"', '""') +
    '"';
  return (
    "\ufeff" +
    [["Cliente", "Ocorrências"], ...data.customers.map((x) => [x.label, x.total])]
      .map((row) => row.map(cell).join(";"))
      .join("\r\n")
  );
}

export function telemetryMetricTone(metric: string) {
  const tones: Record<string, string> = {
    total: "bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400",
    new: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400",
    in_treatment: "bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400",
    awaiting_customer: "bg-orange-50 text-orange-600 dark:bg-orange-500/15 dark:text-orange-400",
    completed: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400",
    monitoredCustomers: "bg-cyan-50 text-cyan-600 dark:bg-cyan-500/15 dark:text-cyan-400",
    activeVehicles: "bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400",
  };
  return tones[metric] ?? "bg-primary/10 text-primary";
}
