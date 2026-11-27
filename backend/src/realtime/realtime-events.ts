import { randomUUID } from "crypto";

export const REALTIME_NAMESPACE = "/realtime";
export const REALTIME_PATH = "/socket.io";

export type RealtimeServerEvent =
  | "schedule.updated"
  | "message.created"
  | "message.status.updated"
  | "message.reaction.updated"
  | "conversation.created"
  | "conversation.updated"
  | "conversation.assignment.updated"
  | "conversation.unread.updated"
  | "connection.status.updated"
  | "instance-access.updated"
  | "authorization.updated"
  | "contact.updated"
  | "contact.tags.updated"
  | "lead.created"
  | "lead.updated"
  | "notification.created"
  | "ticket.created"
  | "ticket.updated"
  | "ticket.status.updated"
  | "ticket.assignment.updated"
  | "ticket.comment.created"
  | "ticket.attachment.created"
  | "ticket.attachment.removed"
  | "campaign.created"
  | "campaign.updated"
  | "campaign.status.updated"
  | "campaign.progress.updated"
  | "campaign.recipient.updated"
  | "campaign.completed"
  | "campaign.failed"
  | "campaign.cancelled"
  | "presence.updated"
  | "typing.started"
  | "typing.stopped";

export type RealtimeEnvelope<T = unknown> = {
  eventId: string;
  event: RealtimeServerEvent;
  version: 1;
  occurredAt: string;
  data: T;
};

export function realtimeEnvelope<T>(
  event: RealtimeServerEvent,
  data: T,
  occurredAt = new Date(),
  eventId: string = randomUUID(),
): RealtimeEnvelope<T> {
  return {
    eventId,
    event,
    version: 1,
    occurredAt: occurredAt.toISOString(),
    data,
  };
}
