import type { Prisma } from "../../generated/prisma";
/** Identity-owned impersonation persistence only; existing challenge/session policy remains with caller. */
export function consumeImpersonationHandoff(
  tx: {
    impersonationSession: Pick<Prisma.TransactionClient["impersonationSession"], "updateMany">;
  },
  sessionId: string,
  now: Date,
) {
  return tx.impersonationSession.updateMany({
    where: {
      id: sessionId,
      status: "ACTIVE",
      handoffConsumedAt: null,
      handoffExpiresAt: { gt: now },
      expiresAt: { gt: now },
    },
    data: { handoffConsumedAt: now },
  });
}
export function stopCurrentImpersonationSession(
  tx: {
    impersonationSession: Pick<Prisma.TransactionClient["impersonationSession"], "updateMany">;
  },
  sessionId: string,
  actorUserId: string,
  stoppedAt: Date,
) {
  return tx.impersonationSession.updateMany({
    where: {
      id: sessionId,
      actorUserId: actorUserId,
      status: "ACTIVE",
    },
    data: { status: "STOPPED", stoppedAt },
  });
}
export async function createImpersonationSession(
  tx: {
    impersonationSession: Pick<
      Prisma.TransactionClient["impersonationSession"],
      "updateMany" | "create"
    >;
  },
  actorUserId: string,
  tenantId: string,
  membershipId: string,
  reason: string,
  ttl: number,
  handoff?: { handoffCodeHash: string; handoffChallenge: string; handoffExpiresAt: Date },
) {
  await tx.impersonationSession.updateMany({
    where: { actorUserId: actorUserId, status: "ACTIVE" },
    data: { status: "STOPPED", stoppedAt: new Date() },
  });
  return tx.impersonationSession.create({
    data: {
      actorUserId: actorUserId,
      tenantId: tenantId,
      impersonatedMembershipId: membershipId,
      reason: reason,
      expiresAt: new Date(Date.now() + ttl * 60_000),
      ...handoff,
    },
  });
}
export function stopImpersonationSession(
  tx: { impersonationSession: Pick<Prisma.TransactionClient["impersonationSession"], "update"> },
  sessionId: string,
) {
  return tx.impersonationSession.update({
    where: { id: sessionId },
    data: { status: "STOPPED", stoppedAt: new Date() },
  });
}
