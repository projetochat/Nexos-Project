import { BadRequestException } from "@nestjs/common";
import { MessageDirection, MessageType, Prisma } from "../generated/prisma";
import type { AuthenticatedUser } from "../auth/auth.types";
/** Chat history participant: caller retains the same database transaction, without transport or lifecycle. */
export class ChatSystemMessageParticipant {
  async createSystemMessage(
    tx: {
      message: Pick<Prisma.TransactionClient["message"], "create">;
      conversation: Pick<Prisma.TransactionClient["conversation"], "update">;
    },
    conversationId: string,
    current: AuthenticatedUser,
    content: string,
    createdAt = new Date(),
    options: { updateConversation?: boolean } = {},
  ) {
    const clean = cleanSystemContent(content);
    await tx.message.create({
      data: {
        tenantId: current.tenantId,
        conversationId,
        direction: MessageDirection.SYSTEM,
        type: MessageType.SYSTEM,
        authorMembershipId: current.membershipId,
        content: clean,
        createdAt,
      },
    });
    if (options.updateConversation === false) return;
    await this.updateConversationFromMessage(
      tx,
      conversationId,
      current.tenantId,
      clean,
      createdAt,
    );
  }
  private updateConversationFromMessage(
    tx: {
      message: Pick<Prisma.TransactionClient["message"], "create">;
      conversation: Pick<Prisma.TransactionClient["conversation"], "update">;
    },
    conversationId: string,
    tenantId: string,
    content: string,
    lastMessageAt: Date,
  ) {
    return tx.conversation.update({
      where: { tenantId_id: { tenantId, id: conversationId } },
      data: { lastMessagePreview: truncatePreview(content), lastMessageAt },
    });
  }
}
function cleanSystemContent(value: string) {
  const content = value.trim();
  if (!content) throw new BadRequestException("Mensagem de sistema vazia.");
  if (content.length > 4000)
    throw new BadRequestException("Mensagem de sistema excede 4000 caracteres.");
  return content;
}
function truncatePreview(content: string) {
  return content.length > 500 ? `${content.slice(0, 497)}...` : content;
}
