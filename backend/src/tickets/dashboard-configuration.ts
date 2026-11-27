import { BadRequestException } from "@nestjs/common";
export const TICKET_DASHBOARD_WIDGETS = [
  "total",
  "open",
  "inProgress",
  "awaitingValidation",
  "completed",
  "devAwaitingApproval",
  "rejected",
  "canceled",
  "byStatus",
  "byCategory",
  "completion",
  "recent",
] as const;
export type TicketDashboardWidgets = Record<(typeof TICKET_DASHBOARD_WIDGETS)[number], boolean>;
export function defaultTicketDashboardWidgets(): TicketDashboardWidgets {
  return Object.fromEntries(
    TICKET_DASHBOARD_WIDGETS.map((id) => [id, true]),
  ) as TicketDashboardWidgets;
}
export function validateTicketDashboardWidgets(value: unknown): TicketDashboardWidgets {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new BadRequestException("Configuração de dashboards inválida.");
  const input = value as Record<string, unknown>;
  if (
    Object.keys(input).length !== TICKET_DASHBOARD_WIDGETS.length ||
    TICKET_DASHBOARD_WIDGETS.some((id) => typeof input[id] !== "boolean") ||
    !TICKET_DASHBOARD_WIDGETS.some((id) => input[id] === true)
  )
    throw new BadRequestException("Selecione ao menos um indicador válido.");
  return Object.fromEntries(
    TICKET_DASHBOARD_WIDGETS.map((id) => [id, input[id]]),
  ) as TicketDashboardWidgets;
}
