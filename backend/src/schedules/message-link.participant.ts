import type { Prisma } from "../generated/prisma";
/** Version-fenced message link; must share the materialization transaction. */
export function linkClaimedScheduleMessage(
  tx: { schedule: Pick<Prisma.TransactionClient["schedule"], "updateMany"> },
  input: { tenantId: string; scheduleId: string; claimedVersion: number },
  messageId: string,
) {
  return tx.schedule.updateMany({
    where: {
      tenantId: input.tenantId,
      id: input.scheduleId,
      executionStatus: "CLAIMED",
      version: input.claimedVersion,
    },
    data: {
      executionStatus: "QUEUED",
      messageId,
      claimedAt: null,
      lastError: null,
      version: { increment: 1 },
    },
  });
}
