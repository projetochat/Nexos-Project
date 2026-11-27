import {
  ConversationStatus,
  MessageDirection,
  MessageStatus,
  MessageType,
  ProtocolModule,
  type Prisma,
} from "../generated/prisma";
import type { AuthenticatedUser } from "../auth/auth.types";
import { nextProtocol, type ProtocolNumberingTransaction } from "../common/protocol-numbering";
import { OUTBOX_MESSAGING_OUTBOUND_REQUESTED } from "../queue/messaging-outbound.queue";

/** Chat-owned technical conversation and durable message intent; no direct provider send. */
export async function queuePortalMessage(
  tx: ProtocolNumberingTransaction & {
    conversation: Pick<Prisma.TransactionClient["conversation"], "create">;
    message: Pick<Prisma.TransactionClient["message"], "create" | "createMany">;
    outboxEvent: Pick<Prisma.TransactionClient["outboxEvent"], "create">;
  },
  input: {
    contact: { id: string };
    current: AuthenticatedUser;
    connectionId: string;
    content: string;
    clientMessageId: string;
  },
) {
  const startedAt = new Date();
  const outboundAt = new Date(startedAt.getTime() + 1);
  const closedAt = new Date(startedAt.getTime() + 2);
  const { protocol } = await nextProtocol(
    tx,
    input.current.tenantId,
    ProtocolModule.CHAT,
    startedAt,
  );
  const startNote = `Conversa iniciada - protocolo ${protocol}.`;
  const endNote = `Conversa encerrada - protocolo ${protocol}.`;
  const conversation = await tx.conversation.create({
    data: {
      tenantId: input.current.tenantId,
      contactId: input.contact.id,
      connectionId: input.connectionId,
      assignedMembershipId: input.current.membershipId,
      status: ConversationStatus.FECHADA,
      protocol,
      createdAt: startedAt,
      closedAt,
      lastMessagePreview: endNote,
      lastMessageAt: closedAt,
    },
    select: { id: true },
  });
  await tx.message.createMany({
    data: [
      {
        tenantId: input.current.tenantId,
        conversationId: conversation.id,
        direction: MessageDirection.SYSTEM,
        type: MessageType.SYSTEM,
        authorMembershipId: input.current.membershipId,
        content: startNote,
        createdAt: startedAt,
      },
      {
        tenantId: input.current.tenantId,
        conversationId: conversation.id,
        direction: MessageDirection.SYSTEM,
        type: MessageType.SYSTEM,
        authorMembershipId: input.current.membershipId,
        content: endNote,
        createdAt: closedAt,
      },
    ],
  });
  const message = await tx.message.create({
    data: {
      tenantId: input.current.tenantId,
      conversationId: conversation.id,
      connectionId: input.connectionId,
      direction: MessageDirection.OUTBOUND,
      type: MessageType.TEXT,
      status: MessageStatus.QUEUED,
      authorMembershipId: input.current.membershipId,
      content: input.content,
      clientMessageId: input.clientMessageId,
      queuedAt: outboundAt,
      createdAt: outboundAt,
    },
    select: { id: true },
  });
  await tx.outboxEvent.create({
    data: {
      tenantId: input.current.tenantId,
      type: OUTBOX_MESSAGING_OUTBOUND_REQUESTED,
      aggregateId: message.id,
      payload: { tenantId: input.current.tenantId, messageId: message.id },
    },
  });
  return { conversationId: conversation.id, messageId: message.id, protocol };
}
