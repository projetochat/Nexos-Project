/** Local atomic participant contract. No provider send; caller retains schedule CAS/claim. */
export const SCHEDULED_MESSAGE_PORT = Symbol("trixus.scheduled-message.v1");
export interface ScheduledMessagePort {
  queueScheduledMessage(input: {
    tenantId: string;
    scheduleId: string;
    claimedVersion: number;
    occurrenceAt: Date;
    conversationId: string;
    createdByMembershipId: string | null;
    content: string;
    attachment?: { fileName: string; mimeType: string; size: number; dataUrl: string } | null;
  }): Promise<unknown>;
}
export class ScheduledMessagePermanentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ScheduledMessagePermanentError";
  }
}
