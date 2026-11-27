import { Prisma } from "../generated/prisma";

export type TicketActorSnapshot = {
  membershipId: string;
  userId: string;
  name: string;
  email: string;
};
/** Tickets retains immutable history attribution in the caller's deletion transaction. */
export async function preserveTicketHistoryActor(
  tx: { ticketHistory: Pick<Prisma.TransactionClient["ticketHistory"], "findMany" | "update"> },
  input: { tenantId: string; membershipId: string; snapshot: TicketActorSnapshot },
) {
  const historyRows = await tx.ticketHistory.findMany({
    where: { tenantId: input.tenantId, actorMembershipId: input.membershipId },
    select: { id: true, metadata: true },
  });
  for (const history of historyRows) {
    const metadata =
      history.metadata && typeof history.metadata === "object" && !Array.isArray(history.metadata)
        ? history.metadata
        : {};
    await tx.ticketHistory.update({
      where: { id: history.id },
      data: {
        metadata: {
          ...metadata,
          actorSnapshot: input.snapshot,
        } as Prisma.InputJsonValue,
      },
    });
  }
  return historyRows.length;
}

/** Returns the original lazy Prisma operations, preserving Promise.all ordering in the caller. */
export function ticketAuthorshipSnapshotOperations(
  tx: {
    ticket: Pick<Prisma.TransactionClient["ticket"], "updateMany">;
    ticketComment: Pick<Prisma.TransactionClient["ticketComment"], "updateMany">;
    ticketApproval: Pick<Prisma.TransactionClient["ticketApproval"], "updateMany">;
    ticketAttachment: Pick<Prisma.TransactionClient["ticketAttachment"], "updateMany">;
  },
  input: { tenantId: string; membershipId: string; authorName: string },
) {
  return [
    tx.ticket.updateMany({
      where: { tenantId: input.tenantId, createdByMembershipId: input.membershipId },
      data: { createdByNameSnapshot: input.authorName },
    }),
    tx.ticketComment.updateMany({
      where: { tenantId: input.tenantId, authorMembershipId: input.membershipId },
      data: { authorNameSnapshot: input.authorName },
    }),
    tx.ticketApproval.updateMany({
      where: { tenantId: input.tenantId, requestedByMembershipId: input.membershipId },
      data: { requestedByNameSnapshot: input.authorName },
    }),
    tx.ticketAttachment.updateMany({
      where: { tenantId: input.tenantId, uploadedByMembershipId: input.membershipId },
      data: { uploadedByNameSnapshot: input.authorName },
    }),
  ];
}
