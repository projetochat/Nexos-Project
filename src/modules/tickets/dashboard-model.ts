import type { ApiTicketCategory, ApiTicketSummary } from "@/lib/trixus-api";
export const TICKET_DASHBOARD_CATEGORIES: { id: ApiTicketCategory; label: string }[] = [
  { id: "SUPORTE", label: "Suporte" },
  { id: "DEV", label: "DEV" },
  { id: "FINANCEIRO", label: "Financeiro" },
  { id: "OPERACIONAL", label: "Operacional" },
];
export function ticketDashboardMonthRange(month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw Error("INVALID_DASHBOARD_MONTH");
  const [year, value] = month.split("-").map(Number);
  return {
    createdFrom: new Date(year, value - 1, 1).toISOString(),
    createdTo: new Date(new Date(year, value, 1).getTime() - 1).toISOString(),
  };
}
/** Ticket createdTo is inclusive; visible dates cover whole local civil days. */
export function ticketDashboardDateRange(start: string, end: string) {
  const from = new Date(start + "T00:00:00"),
    next = new Date(end + "T00:00:00");
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(start) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(end) ||
    !Number.isFinite(from.getTime()) ||
    !Number.isFinite(next.getTime()) ||
    start > end
  )
    return undefined;
  next.setDate(next.getDate() + 1);
  return { createdFrom: from.toISOString(), createdTo: new Date(next.getTime() - 1).toISOString() };
}
export function ticketDashboardMetrics(summary: ApiTicketSummary, dev: ApiTicketSummary) {
  const sum = (...keys: (keyof ApiTicketSummary["counts"])[]) =>
    keys.reduce((n, key) => n + (summary.counts[key] ?? 0), 0);
  return {
    total: summary.total,
    open: sum("ABERTO", "AGUARDANDO", "NOVO", "NA_FILA"),
    inProgress: sum("EM_ANDAMENTO", "EM_EXECUCAO"),
    awaitingValidation: sum("CONCLUIDA"),
    completed: sum("RESOLVIDO", "FECHADO", "VALIDADO"),
    awaitingApproval: sum("AGUARDANDO_APROVACAO"),
    devAwaitingApproval: dev.counts.AGUARDANDO_APROVACAO ?? 0,
    rejected: sum("REPROVADO"),
    canceled: sum("CANCELADO"),
  };
}

export const TICKET_DASHBOARD_WIDGET_DEFINITIONS = [
  { id: "total", label: "Total de chamados" },
  { id: "open", label: "Chamados abertos" },
  { id: "inProgress", label: "Em atendimento" },
  { id: "awaitingValidation", label: "Aguardando validação" },
  { id: "completed", label: "Concluídos" },
  { id: "devAwaitingApproval", label: "DEV aguardando aprovação" },
  { id: "rejected", label: "Reprovados" },
  { id: "canceled", label: "Cancelados" },
  { id: "byStatus", label: "Chamados por situação" },
  { id: "byCategory", label: "Chamados por tipo" },
  { id: "completion", label: "Percentual de conclusão" },
  { id: "recent", label: "Chamados recentes" },
];
