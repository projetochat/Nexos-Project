import { NotificationKind, type Prisma } from "../generated/prisma";
/** Bounded lead-notification producer. Caller already resolved active, scoped recipient membership IDs. */
export async function createLeadNotifications(
  tx: { notification: Pick<Prisma.TransactionClient["notification"], "createMany" | "findMany"> },
  input: {
    tenantId: string;
    leadId: string;
    connectionId: string | null;
    departmentId: string | null;
  },
  uniqueRecipients: string[],
  body: string,
) {
  await tx.notification.createMany({
    data: uniqueRecipients.map((membershipId) => ({
      tenantId: input.tenantId,
      membershipId,
      departmentId: input.departmentId,
      connectionId: input.connectionId,
      kind: NotificationKind.LEAD_CREATED,
      title: "Novo lead recebido",
      body: body,
      entityType: "lead",
      entityId: input.leadId,
    })),
  });
  return tx.notification.findMany({
    where: {
      tenantId: input.tenantId,
      entityType: "lead",
      entityId: input.leadId,
      kind: NotificationKind.LEAD_CREATED,
    },
    select: {
      id: true,
      membershipId: true,
      departmentId: true,
      connectionId: true,
      kind: true,
    },
  });
}
