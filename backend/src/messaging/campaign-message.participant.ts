import {
  ConversationStatus,
  MessageDirection,
  MessageMediaState,
  MessageStatus,
  type MessageType,
  type Prisma,
} from "../generated/prisma";
import type { StoredMessagingMedia } from "./media/messaging-media-storage.service";
import { OUTBOX_MESSAGING_OUTBOUND_REQUESTED } from "../queue/messaging-outbound.queue";

/** Chat-owned writes; the caller keeps the Campaign claim marker in the same transaction. */
export async function queueCampaignMessage(
  tx: {
    conversation: Pick<Prisma.TransactionClient["conversation"], "create" | "findFirst" | "update">;
    message: Pick<Prisma.TransactionClient["message"], "create">;
    outboxEvent: Pick<Prisma.TransactionClient["outboxEvent"], "create">;
  },
  input: {
    campaign: {
      id: string;
      tenantId: string;
      connectionId: string;
      createdByMembershipId: string | null;
    };
    recipientId: string;
    contactId: string;
    content: string;
    type: MessageType;
    stored: Pick<
      StoredMessagingMedia,
      "objectKey" | "checksum" | "mimeType" | "fileName" | "sizeBytes"
    > | null;
    now: Date;
  },
) {
  const conversation = await resolveConversation(tx, {
    tenantId: input.campaign.tenantId,
    contactId: input.contactId,
    connectionId: input.campaign.connectionId,
  });
  const saved = await tx.message.create({
    data: {
      tenantId: input.campaign.tenantId,
      conversationId: conversation.id,
      connectionId: input.campaign.connectionId,
      direction: MessageDirection.OUTBOUND,
      type: input.type,
      ...(input.stored
        ? {
            mediaStorageKey: input.stored.objectKey,
            mediaMimeType: input.stored.mimeType,
            mediaFileName: input.stored.fileName,
            mediaSize: input.stored.sizeBytes,
            mediaChecksum: input.stored.checksum,
            mediaState: MessageMediaState.READY,
            mediaCaption: input.content || null,
          }
        : {}),
      status: MessageStatus.QUEUED,
      authorMembershipId: input.campaign.createdByMembershipId,
      content: input.content,
      clientMessageId: `campaign:${input.recipientId}`,
      campaignId: input.campaign.id,
      campaignRecipientId: input.recipientId,
      createdAt: input.now,
    },
  });
  await tx.conversation.update({
    where: { tenantId_id: { tenantId: input.campaign.tenantId, id: conversation.id } },
    data: {
      lastMessagePreview: truncatePreview(input.content || input.stored?.fileName || ""),
      lastMessageAt: input.now,
    },
  });
  await tx.outboxEvent.create({
    data: {
      tenantId: input.campaign.tenantId,
      type: OUTBOX_MESSAGING_OUTBOUND_REQUESTED,
      aggregateId: saved.id,
      payload: { tenantId: input.campaign.tenantId, messageId: saved.id },
    },
  });
  return saved;
}

async function resolveConversation(
  tx: {
    conversation: Pick<Prisma.TransactionClient["conversation"], "create" | "findFirst" | "update">;
  },
  input: { tenantId: string; contactId: string; connectionId: string },
) {
  const existing = await tx.conversation.findFirst({
    where: {
      tenantId: input.tenantId,
      contactId: input.contactId,
      connectionId: input.connectionId,
      isGroup: false,
      archivedAt: null,
    },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
  });
  if (existing) return existing;
  return tx.conversation.create({
    data: {
      tenantId: input.tenantId,
      contactId: input.contactId,
      connectionId: input.connectionId,
      status: ConversationStatus.ABERTA,
      isGroup: false,
    },
  });
}

function truncatePreview(content: string) {
  return content.length > 500 ? `${content.slice(0, 497)}...` : content;
}
