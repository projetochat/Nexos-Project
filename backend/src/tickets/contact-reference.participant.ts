import { Prisma } from "../generated/prisma";
import { ConflictException } from "@nestjs/common";

/** Tickets owns the referential unlink; caller owns deletion and the transaction. */
export function detachTicketRequesterContact(
  tx: { ticket: Pick<Prisma.TransactionClient["ticket"], "updateMany"> },
  tenantId: string,
  contactId: string,
) {
  return tx.ticket.updateMany({
    where: { tenantId, requesterContactId: contactId },
    data: { requesterContactId: null },
  });
}
export function detachTicketConversations(
  tx: { ticket: Pick<Prisma.TransactionClient["ticket"], "updateMany"> },
  tenantId: string,
  conversationIds: string[],
) {
  return tx.ticket.updateMany({
    where: { tenantId, conversationId: { in: conversationIds } },
    data: { conversationId: null },
  });
}

/**
 * Tickets owns conversation/AI reference changes and their audit history.
 * The caller keeps this participant inside the same deletion transaction.
 */
export async function detachTicketReferencesForMessagingRemoval(
  tx: {
    ticket: Pick<Prisma.TransactionClient["ticket"], "findMany" | "updateMany">;
    ticketHistory: Pick<Prisma.TransactionClient["ticketHistory"], "createMany">;
  },
  input: {
    tenantId: string;
    conversationIds: string[];
    aiExecutionIds: string[];
    actorMembershipId: string;
    connectionId: string;
  },
) {
  const conditions = [
    ...(input.conversationIds.length ? [{ conversationId: { in: input.conversationIds } }] : []),
    ...(input.aiExecutionIds.length ? [{ aiExecutionId: { in: input.aiExecutionIds } }] : []),
  ];
  if (!conditions.length) return 0;

  const ticketLinks = await tx.ticket.findMany({
    where: { tenantId: input.tenantId, OR: conditions },
    orderBy: { id: "asc" },
    select: { id: true, conversationId: true, aiExecutionId: true },
  });
  if (!ticketLinks.length) return 0;

  const unlinked = await tx.ticket.updateMany({
    where: { tenantId: input.tenantId, id: { in: ticketLinks.map((ticket) => ticket.id) } },
    data: { conversationId: null, aiExecutionId: null },
  });
  if (unlinked.count !== ticketLinks.length) {
    throw new ConflictException(
      "Os vínculos dos chamados mudaram durante a exclusão. Atualize a tela e tente novamente.",
    );
  }

  await tx.ticketHistory.createMany({
    data: ticketLinks.map((ticket) => ({
      tenantId: input.tenantId,
      ticketId: ticket.id,
      actorMembershipId: input.actorMembershipId,
      event: "ticket.messaging_connection_removed",
      fromValue: JSON.stringify({
        conversationId: ticket.conversationId,
        aiExecutionId: ticket.aiExecutionId,
      }),
      toValue: null,
      metadata: { connectionId: input.connectionId },
    })),
  });
  return ticketLinks.length;
}

/** Retention removes conversation history, never the business ticket. Audit the referential unlink atomically. */
export async function detachTicketReferencesForHistoryRetention(
  tx: Pick<Prisma.TransactionClient, "ticket" | "ticketHistory" | "$queryRaw">,
  input: {
    tenantId: string;
    conversationIds: string[];
    aiExecutionIds: string[];
    actorMembershipId?: string;
  },
) {
  const links = await tx.$queryRaw<
    Array<{ id: string; conversationId: string | null; aiExecutionId: string | null }>
  >(
    Prisma.sql`SELECT id,"conversationId","aiExecutionId" FROM public.tickets
      WHERE "tenantId"=${input.tenantId} AND
      ("conversationId" IN (${Prisma.join(input.conversationIds.length ? input.conversationIds : [""])}) OR
       "aiExecutionId" IN (${Prisma.join(input.aiExecutionIds.length ? input.aiExecutionIds : [""])}))
      ORDER BY id FOR UPDATE`,
  );
  for (const item of links) {
    const next = {
      conversationId:
        item.conversationId && input.conversationIds.includes(item.conversationId)
          ? null
          : item.conversationId,
      aiExecutionId:
        item.aiExecutionId && input.aiExecutionIds.includes(item.aiExecutionId)
          ? null
          : item.aiExecutionId,
    };
    await tx.ticket.updateMany({
      where: { tenantId: input.tenantId, id: item.id },
      data: next,
    });
    await tx.ticketHistory.createMany({
      data: [
        {
          tenantId: input.tenantId,
          ticketId: item.id,
          actorMembershipId: input.actorMembershipId ?? null,
          event: "ticket.conversation_history_removed",
          fromValue: JSON.stringify({
            conversationId: item.conversationId,
            aiExecutionId: item.aiExecutionId,
          }),
          toValue: JSON.stringify(next),
        },
      ],
    });
  }
}
