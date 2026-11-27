import type { Prisma } from "../generated/prisma";

/** Chat retains historical attribution before Identity removes a membership; same transaction. */
export async function preserveChatMembershipAuthorship(
  tx: {
    message: Pick<Prisma.TransactionClient["message"], "updateMany">;
    conversation: Pick<Prisma.TransactionClient["conversation"], "updateMany">;
    messageReaction: Pick<Prisma.TransactionClient["messageReaction"], "updateMany">;
  },
  input: { tenantId: string; membershipId: string; authorName: string },
) {
  const authoredMessages = await tx.message.updateMany({
    where: {
      tenantId: input.tenantId,
      authorMembershipId: input.membershipId,
      participantName: null,
    },
    data: { participantName: input.authorName },
  });
  const assignedConversations = await tx.conversation.updateMany({
    where: {
      tenantId: input.tenantId,
      assignedMembershipId: input.membershipId,
    },
    data: { assignedMembershipNameSnapshot: input.authorName },
  });
  await tx.messageReaction.updateMany({
    where: {
      tenantId: input.tenantId,
      actorMembershipId: input.membershipId,
      externalParticipantName: null,
    },
    data: { externalParticipantName: input.authorName },
  });
  return { authoredMessages, assignedConversations };
}
