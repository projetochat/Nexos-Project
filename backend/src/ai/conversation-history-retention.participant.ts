import { BadRequestException } from "@nestjs/common";
import type { Prisma } from "../generated/prisma";
/** AI owns deletion of completed execution history; pending executions are never discarded. */
export async function historyRetentionAiExecutions(
  tx: Pick<Prisma.TransactionClient, "aiExecution">,
  tenantId: string,
  conversationId: string,
) {
  const rows = await tx.aiExecution.findMany({
    where: { tenantId, conversationId },
    select: { id: true, status: true },
    orderBy: { id: "asc" },
  });
  if (rows.some((item) => item.status === "PENDING"))
    throw new BadRequestException(
      "Existe processamento de IA em andamento. A conversa foi preservada.",
    );
  return rows.map((item) => item.id);
}
export async function deleteHistoryRetentionAiExecutions(
  tx: Pick<Prisma.TransactionClient, "aiExecution">,
  tenantId: string,
  ids: string[],
) {
  if (ids.length)
    await tx.aiExecution.deleteMany({
      where: { tenantId, id: { in: ids }, status: { not: "PENDING" } },
    });
}
