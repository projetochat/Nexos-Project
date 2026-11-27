import type { RealtimeServerEvent } from "./realtime-events";
export const REALTIME_PUBLISH_REQUESTED = "realtime.publish.requested.v1";
export type RealtimeIntent = {
  version: 1;
  tenantId: string;
  target: Record<string, string>;
  event: RealtimeServerEvent;
  data: unknown;
  correlationId?: string;
};
export const REALTIME_DOMAIN_EVENTS = new Set<RealtimeServerEvent>([
  "schedule.updated",
  "message.created",
  "message.status.updated",
  "message.reaction.updated",
  "conversation.created",
  "conversation.updated",
  "conversation.assignment.updated",
  "conversation.unread.updated",
  "connection.status.updated",
  "instance-access.updated",
  "authorization.updated",
  "contact.updated",
  "contact.tags.updated",
  "lead.created",
  "lead.updated",
  "notification.created",
  "ticket.created",
  "ticket.updated",
  "ticket.status.updated",
  "ticket.assignment.updated",
  "ticket.comment.created",
  "ticket.attachment.created",
  "ticket.attachment.removed",
  "campaign.created",
  "campaign.updated",
  "campaign.status.updated",
  "campaign.progress.updated",
  "campaign.recipient.updated",
  "campaign.completed",
  "campaign.failed",
  "campaign.cancelled",
]);
