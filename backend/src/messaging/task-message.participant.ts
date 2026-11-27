import { BadRequestException } from "@nestjs/common";
import { MessageDirection, MessageType, MessageStatus, type Prisma } from "../generated/prisma";
import type { AuthenticatedUser } from "../auth/auth.types";
import { conversationVisibilityWhere } from "../conversations/conversation-visibility";
import { OUTBOX_MESSAGING_OUTBOUND_REQUESTED } from "../queue/messaging-outbound.queue";

/** Chat-owned enqueue. The Tasks participant retains its lock, delivery and history in the same commit. */
export async function queueTaskMessage(
  tx: {
    conversation: Pick<Prisma.TransactionClient["conversation"], "create" | "findFirst" | "update">;
    message: Pick<Prisma.TransactionClient["message"], "create" | "findFirst">;
    outboxEvent: Pick<Prisma.TransactionClient["outboxEvent"], "create">;
  },
  input: {
    tenantId: string;
    connectionId: string;
    actor: AuthenticatedUser;
    recipient: { id: string; kind: "contact" | "group"; conversationId?: string };
    content: string;
    clientMessageId: string;
  },
) {
  const recipient = input.recipient;
  let conversation;
  if (recipient.kind === "group") {
    conversation = await tx.conversation.findFirst({
      where: {
        AND: [
          {
            id: recipient.conversationId,
            tenantId: input.tenantId,
            isGroup: true,
            connectionId: input.connectionId,
            archivedAt: null,
          },
          conversationVisibilityWhere(input.actor),
        ],
      },
    });
    if (!conversation) throw new BadRequestException("Grupo fora do escopo.");
  } else {
    conversation = await tx.conversation.findFirst({
      where: {
        AND: [
          {
            tenantId: input.tenantId,
            contactId: recipient.id,
            connectionId: input.connectionId,
            isGroup: false,
            archivedAt: null,
          },
          conversationVisibilityWhere(input.actor),
        ],
      },
      orderBy: { updatedAt: "desc" },
    });
    if (!conversation) {
      const hidden = await tx.conversation.findFirst({
        where: {
          tenantId: input.tenantId,
          contactId: recipient.id,
          connectionId: input.connectionId,
          archivedAt: null,
        },
      });
      if (hidden) throw new BadRequestException("Conversa fora do escopo.");
      conversation = await tx.conversation.create({
        data: {
          tenantId: input.tenantId,
          contactId: recipient.id,
          connectionId: input.connectionId,
          status: "ABERTA",
          isGroup: false,
        },
      });
    }
  }
  const clientMessageId = input.clientMessageId;
  let message = await tx.message.findFirst({
    where: { tenantId: input.tenantId, conversationId: conversation.id, clientMessageId },
  });
  if (!message) {
    message = await tx.message.create({
      data: {
        tenantId: input.tenantId,
        conversationId: conversation.id,
        connectionId: input.connectionId,
        direction: MessageDirection.OUTBOUND,
        type: MessageType.TEXT,
        status: MessageStatus.QUEUED,
        authorMembershipId: input.actor.membershipId,
        content: input.content,
        clientMessageId,
      },
    });
    await tx.conversation.update({
      where: { id: conversation.id },
      data: {
        lastMessageAt: new Date(),
        lastMessagePreview: input.content.slice(0, 120),
      },
    });
    await tx.outboxEvent.create({
      data: {
        tenantId: input.tenantId,
        type: OUTBOX_MESSAGING_OUTBOUND_REQUESTED,
        aggregateId: message.id,
        payload: { tenantId: input.tenantId, messageId: message.id },
      },
    });
  }
  return message;
}
