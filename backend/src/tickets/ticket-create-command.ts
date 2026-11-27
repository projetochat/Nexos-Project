import { ConflictException } from "@nestjs/common";
import { createHash } from "node:crypto";
import type { AuthenticatedUser } from "../auth/auth.types";
import { OutboxEventStatus, type Prisma } from "../generated/prisma";
import type { CreateTicketDto } from "./dto/create-ticket.dto";

/** Durable receipts have their own namespace and are never messaging jobs. */
export const TICKET_CREATE_RECEIPT = "ticket.create.receipt.v1";
export function ticketCreateActorFingerprint(actor: AuthenticatedUser) {
  return createHash("sha256")
    .update(
      JSON.stringify({
        userId: actor.userId,
        membershipId: actor.membershipId,
        portalAccessId: actor.portalAccessId ?? null,
      }),
    )
    .digest("hex");
}
export function ticketCreateCommand(dto: CreateTicketDto, actor: AuthenticatedUser) {
  if (!dto.idempotencyKey) return null; // Existing API clients remain compatible.
  const { idempotencyKey, ...input } = dto;
  // Sorting keys makes serialization independent of HTTP property order.
  const canonical = Object.fromEntries(
    Object.entries(input).sort(([a], [b]) => a.localeCompare(b)),
  );
  const fingerprint = createHash("sha256")
    .update(
      JSON.stringify({
        input: canonical,
        userId: actor.userId,
        membershipId: actor.membershipId,
        portalAccessId: actor.portalAccessId ?? null,
      }),
    )
    .digest("hex");
  return {
    tenantId: actor.tenantId,
    type: TICKET_CREATE_RECEIPT,
    aggregateId: `tickets:create:${idempotencyKey}`,
    fingerprint,
    actorFingerprint: ticketCreateActorFingerprint(actor),
  };
}
export type TicketCreateCommand = NonNullable<ReturnType<typeof ticketCreateCommand>>;
type ReceiptDb = Pick<Prisma.TransactionClient, "outboxEvent">;
export async function readTicketCreateReceipt(db: ReceiptDb, command: TicketCreateCommand) {
  const { fingerprint } = command;
  const identity = {
    tenantId: command.tenantId,
    type: command.type,
    aggregateId: command.aggregateId,
  };
  const receipt = await db.outboxEvent.findUnique({
    where: { tenantId_type_aggregateId: identity },
    select: { payload: true },
  });
  if (!receipt) return null;
  const payload = receipt.payload as { fingerprint?: string; ticketId?: string } | null;
  if (!payload || payload.fingerprint !== fingerprint || !payload.ticketId) {
    throw new ConflictException({ code: "TICKET_CREATE_COMMAND_CONFLICT" });
  }
  return payload.ticketId;
}
export async function lockTicketCreateCommand(
  tx: Prisma.TransactionClient,
  command: TicketCreateCommand,
) {
  // Transaction lock serializes competing processes, without holding a session lock.
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${command.tenantId}), hashtext(${command.aggregateId}))::text`;
}
export async function recordTicketCreateReceipt(
  db: ReceiptDb,
  command: TicketCreateCommand,
  ticketId: string,
) {
  const { fingerprint, actorFingerprint, ...identity } = command;
  await db.outboxEvent.create({
    data: {
      ...identity,
      status: OutboxEventStatus.PROCESSED,
      processedAt: new Date(),
      payload: { fingerprint, actorFingerprint, ticketId },
    },
  });
}
