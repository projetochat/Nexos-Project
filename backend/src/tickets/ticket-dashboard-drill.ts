import { BadRequestException } from "@nestjs/common";
import { Prisma, TicketCategory, TicketStatus } from "../generated/prisma";
/** Same status buckets as the internal dashboard; intersect with visibleWhere. */
const buckets: Record<string, TicketStatus[]> = {
  open: [TicketStatus.ABERTO, TicketStatus.AGUARDANDO, TicketStatus.NOVO, TicketStatus.NA_FILA],
  inProgress: [TicketStatus.EM_ANDAMENTO, TicketStatus.EM_EXECUCAO],
  awaitingApproval: [TicketStatus.AGUARDANDO_APROVACAO],
  awaitingValidation: [TicketStatus.CONCLUIDA],
  completed: [TicketStatus.RESOLVIDO, TicketStatus.FECHADO, TicketStatus.VALIDADO],
  rejected: [TicketStatus.REPROVADO],
  canceled: [TicketStatus.CANCELADO],
};
export function ticketDashboardSegmentWhere(
  group: string,
  segment: string,
): Prisma.TicketWhereInput {
  if (group === "byCategory" && Object.values(TicketCategory).includes(segment as TicketCategory))
    return { category: segment as TicketCategory };
  if (group === "byStatus" && Object.hasOwn(buckets, segment))
    return { status: { in: buckets[segment] } };
  if (group === "completion" && segment === "completed")
    return { status: { in: buckets.completed } };
  if (group === "completion" && segment === "remaining")
    return { status: { notIn: buckets.completed } };
  throw new BadRequestException("Segmento de chamados inválido.");
}
