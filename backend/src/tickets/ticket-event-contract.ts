import type { RealtimeServerEvent } from "../realtime/realtime-events";
export const TICKET_EVENT_METHODS = {
  publishTicketCreated: "ticket.created",
  publishTicketUpdated: "ticket.updated",
  publishTicketStatusUpdated: "ticket.status.updated",
  publishTicketAssignmentUpdated: "ticket.assignment.updated",
  publishTicketCommentCreated: "ticket.comment.created",
  publishTicketAttachmentCreated: "ticket.attachment.created",
  publishTicketAttachmentRemoved: "ticket.attachment.removed",
} as const satisfies Record<string, RealtimeServerEvent>;
export type TicketEventMethod = keyof typeof TICKET_EVENT_METHODS;
export type TicketEventInput = { tenantId: string; ticketId: string; [key: string]: unknown };
export type TicketEventIntent = { version: 1; method: TicketEventMethod; input: TicketEventInput };
export const TICKET_EVENT_REQUESTED = "ticket.event.publish.requested";
export function ticketEventTargets(intent: TicketEventIntent) {
  const { method, input } = intent;
  const minimal =
    method === "publishTicketCommentCreated" || method === "publishTicketAttachmentCreated";
  const tenant = {
    target: { tenantId: input.tenantId },
    data: minimal ? { tenantId: input.tenantId, ticketId: input.ticketId } : input,
    scope: "tenant",
  };
  const ticket = { target: { ticketId: input.ticketId }, data: input, scope: "ticket" };
  return minimal || method === "publishTicketAttachmentRemoved"
    ? [ticket, tenant]
    : [tenant, ticket];
}
