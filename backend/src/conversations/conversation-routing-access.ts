import { randomUUID } from "node:crypto";
import { ForbiddenException } from "@nestjs/common";
import { Prisma } from "../generated/prisma";
export type ConversationRoutingAccessState = {
  preferredMembershipId: string | null;
  substituteMembershipId: string | null;
  reason: string;
  preservePreferredSignature: boolean;
  coverageEndsAt: Date | null;
  coverageStartedAt?: Date | null;
};
/** Read under the owning conversation transaction; never replaces instance/department guards. */
export async function readConversationRoutingState(
  tx: Pick<Prisma.TransactionClient, "$queryRaw">,
  tenantId: string,
  conversationId: string,
) {
  const [state] = await tx.$queryRaw<ConversationRoutingAccessState[]>(
    Prisma.sql`SELECT "preferredMembershipId","substituteMembershipId",reason,"preservePreferredSignature","coverageEndsAt","coverageStartedAt" FROM conversation_routing_states WHERE "tenantId"=${tenantId} AND "conversationId"=${conversationId}`,
  );
  return state ?? null;
}
export function routingStateAllowsOperator(
  state: ConversationRoutingAccessState | null,
  membershipId: string,
  assignedMembershipId: string | null,
  now = new Date(),
) {
  if (!state?.preferredMembershipId) return true;
  if (state.reason === "admin-override") return membershipId === assignedMembershipId;
  if (state.reason === "substitution")
    return (
      membershipId === state.substituteMembershipId ||
      (membershipId === state.preferredMembershipId &&
        Boolean(state.coverageEndsAt && now > state.coverageEndsAt))
    );
  return membershipId === state.preferredMembershipId;
}
export async function assertRoutingSendAccess(
  tx: Prisma.TransactionClient,
  tenantId: string,
  conversationId: string,
  membershipId: string,
  now = new Date(),
) {
  const rows = await tx.$queryRaw<
    Array<{ assignedMembershipId: string | null; status: string; conversationType: string }>
  >(
    Prisma.sql`SELECT "assignedMembershipId",status,"conversationType" FROM conversations WHERE "tenantId"=${tenantId} AND id=${conversationId} AND "archivedAt" IS NULL FOR SHARE`,
  );
  if (!rows[0]) throw new ForbiddenException("Conversa indisponível.");
  if (
    rows[0].status === "FECHADA" ||
    rows[0].status === "AGUARDANDO" ||
    (rows[0].conversationType === "DIRECT" && rows[0].assignedMembershipId === null)
  )
    throw new ForbiddenException("Conversa indisponível para envio.");
  const state = await readConversationRoutingState(tx, tenantId, conversationId);
  if (!routingStateAllowsOperator(state, membershipId, rows[0].assignedMembershipId, now))
    throw new ForbiddenException(
      "Esta conversa está reservada ao atendente preferencial ou à suplência autorizada.",
    );
  return state;
}

export async function assertRoutingAssignmentAccess(
  tx: Prisma.TransactionClient,
  conversation: {
    id: string;
    tenantId: string;
    contactId: string;
    protocol: string | null;
    assignedMembershipId: string | null;
  },
  targetMembershipId: string | null,
  actor: { membershipId: string; roleKey: string },
  interventionReason?: string,
  now = new Date(),
) {
  let state = await readConversationRoutingState(tx, conversation.tenantId, conversation.id);
  if (!conversation.protocol || !conversation.assignedMembershipId) {
    const [preference] = await tx.$queryRaw<
      Array<{ preferredMembershipId: string | null; allowVacationSubstitution: boolean }>
    >(
      Prisma.sql`SELECT "preferredMembershipId","allowVacationSubstitution" FROM contact_routing_preferences WHERE "tenantId"=${conversation.tenantId} AND "contactId"=${conversation.contactId}`,
    );
    if (!preference?.preferredMembershipId) return { state: null, override: false };
    const [vacation] = await tx.$queryRaw<
      Array<{
        substituteMembershipId: string | null;
        preservePreferredSignature: boolean;
        startsAt: Date;
        endsAt: Date;
      }>
    >(
      Prisma.sql`SELECT "substituteMembershipId","preservePreferredSignature","startsAt","endsAt" FROM membership_vacation_plans WHERE "tenantId"=${conversation.tenantId} AND "membershipId"=${preference.preferredMembershipId} AND enabled=true AND "startsAt"<=${now} AND "endsAt">=${now}`,
    );
    state = {
      preferredMembershipId: preference.preferredMembershipId,
      substituteMembershipId: preference.preferredMembershipId
        ? (vacation?.substituteMembershipId ?? null)
        : null,
      reason:
        preference.preferredMembershipId && vacation?.substituteMembershipId
          ? "substitution"
          : "preferred",
      preservePreferredSignature: Boolean(
        preference.preferredMembershipId && vacation?.preservePreferredSignature,
      ),
      coverageEndsAt: vacation?.endsAt ?? null,
      coverageStartedAt: vacation?.startsAt ?? null,
    };
  }
  if (!state?.preferredMembershipId) return { state: null, override: false };
  const allowed =
    targetMembershipId !== null &&
    routingStateAllowsOperator(state, targetMembershipId, conversation.assignedMembershipId, now);
  if (allowed) return { state, override: false };
  if (actor.roleKey !== "tenant_admin" || !interventionReason?.trim())
    throw new ForbiddenException(
      "Conversa exclusiva do atendente preferencial. A intervenção administrativa exige justificativa.",
    );
  return { state, override: true };
}

export async function recordManualRoutingAssignment(
  tx: Prisma.TransactionClient,
  tenantId: string,
  conversationId: string,
  actorMembershipId: string,
  targetMembershipId: string | null,
  access: { state: ConversationRoutingAccessState | null; override: boolean },
  reason?: string,
) {
  const state = access.state;
  if (!state) return;
  const routingReason = access.override ? "admin-override" : state.reason;
  await tx.$executeRaw(Prisma.sql`INSERT INTO conversation_routing_states ("tenantId","conversationId","preferredMembershipId","substituteMembershipId",reason,"preservePreferredSignature","coverageStartedAt","coverageEndsAt","updatedAt")
    VALUES (${tenantId},${conversationId},${state.preferredMembershipId},${state.substituteMembershipId},${routingReason},${!access.override && state.preservePreferredSignature},${routingReason === "substitution" ? (state.coverageStartedAt ?? null) : null},${routingReason === "substitution" ? state.coverageEndsAt : null},NOW())
    ON CONFLICT ("tenantId","conversationId") DO UPDATE SET "preferredMembershipId"=EXCLUDED."preferredMembershipId","substituteMembershipId"=EXCLUDED."substituteMembershipId",reason=EXCLUDED.reason,"preservePreferredSignature"=EXCLUDED."preservePreferredSignature","coverageStartedAt"=EXCLUDED."coverageStartedAt","coverageEndsAt"=EXCLUDED."coverageEndsAt",version=conversation_routing_states.version+1,"updatedAt"=NOW()`);
  await tx.$executeRaw(Prisma.sql`INSERT INTO conversation_routing_history(id,"tenantId","actorMembershipId","targetType","targetId",action,"after",reason)
    VALUES(${randomUUID()},${tenantId},${actorMembershipId},'conversation',${conversationId},${access.override ? "admin-override" : "manual-assignment"},${JSON.stringify({ assignedMembershipId: targetMembershipId, reason: routingReason })}::jsonb,${reason?.trim() || null})`);
}
