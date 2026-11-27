import type { Prisma } from "../generated/prisma";

/** Domain-owned department reference operations; returns original lazy Prisma promises. */
export function detachDepartmentConversations(
  tx: { conversation: Pick<Prisma.TransactionClient["conversation"], "updateMany"> },
  tenantId: string,
  departmentId: string,
) {
  return tx.conversation.updateMany({
    where: { tenantId, departmentId },
    data: { departmentId: null },
  });
}
export function detachDepartmentLeads(
  tx: { lead: Pick<Prisma.TransactionClient["lead"], "updateMany"> },
  tenantId: string,
  departmentId: string,
) {
  return tx.lead.updateMany({ where: { tenantId, departmentId }, data: { departmentId: null } });
}
export function detachDepartmentQuickReplies(
  tx: { quickReply: Pick<Prisma.TransactionClient["quickReply"], "updateMany"> },
  tenantId: string,
  departmentId: string,
) {
  return tx.quickReply.updateMany({
    where: { tenantId, departmentId },
    data: { departmentId: null },
  });
}
export function migrateConversationDepartment(
  tx: { conversation: Pick<Prisma.TransactionClient["conversation"], "update"> },
  conversationId: string,
  departmentId: string,
) {
  return tx.conversation.update({ where: { id: conversationId }, data: { departmentId } });
}
