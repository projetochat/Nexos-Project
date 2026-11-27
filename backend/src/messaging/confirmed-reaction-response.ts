import { Prisma, MessageDirection } from "../generated/prisma";
import type { AuthenticatedUser } from "../auth/auth.types";

/** Confirm only the inbound messages that existed when this reaction was requested. */
export async function acknowledgeReactionResponse(
  tx: Prisma.TransactionClient,
  current: AuthenticatedUser,
  conversationId: string,
  cutoff: Date,
) {
  await tx.$queryRaw(
    Prisma.sql`SELECT id FROM conversations WHERE "tenantId"=${current.tenantId} AND id=${conversationId} FOR UPDATE`,
  );
  await tx.$executeRaw(
    Prisma.sql`INSERT INTO trixus_chat_workspace.responses(tenant_id,conversation_id,responded_at,confirmed_at)VALUES(${current.tenantId},${conversationId},${cutoff},CURRENT_TIMESTAMP) ON CONFLICT(tenant_id,conversation_id)DO UPDATE SET responded_at=GREATEST(trixus_chat_workspace.responses.responded_at,EXCLUDED.responded_at),confirmed_at=CURRENT_TIMESTAMP`,
  );
  await tx.message.updateMany({
    where: {
      tenantId: current.tenantId,
      conversationId,
      direction: MessageDirection.INBOUND,
      readAt: null,
      createdAt: { lte: cutoff },
    },
    data: { readAt: new Date() },
  });
  const unreadCount = await tx.message.count({
    where: {
      tenantId: current.tenantId,
      conversationId,
      direction: MessageDirection.INBOUND,
      readAt: null,
    },
  });
  await tx.conversation.update({
    where: { tenantId_id: { tenantId: current.tenantId, id: conversationId } },
    data: { unreadCount },
  });
  return unreadCount;
}
