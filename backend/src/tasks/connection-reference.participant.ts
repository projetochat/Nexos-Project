import type { Prisma } from "../generated/prisma";
/** Tasks-owned definitions and notification cleanup; caller preserves the connection deletion commit. */
export function deleteConnectionNotifications(
  tx: { notification: Pick<Prisma.TransactionClient["notification"], "deleteMany"> },
  tenantId: string,
  connectionId: string,
) {
  return tx.notification.deleteMany({ where: { tenantId, connectionId } });
}
export function deleteConnectionSchedules(
  tx: { schedule: Pick<Prisma.TransactionClient["schedule"], "deleteMany"> },
  tenantId: string,
  connectionId: string,
) {
  return tx.schedule.deleteMany({ where: { tenantId, connectionId } });
}
