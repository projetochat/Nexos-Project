import { readConversationRoutingState } from "./conversation-routing-access";
import { ForbiddenException } from "@nestjs/common";
import { assertProductConnectionUse } from "../platform/product-connection-license.service";
import { licensedChatRoutingMembers } from "../platform/chat-routing-membership-access.participant";
import { randomUUID } from "node:crypto";
import { Prisma, ConversationStatus, ProtocolModule } from "../generated/prisma";
import { roleConnectionIds, roleChatScopes } from "../auth/connection-access";
import { effectivePermissions } from "../auth/effective-permissions";
import { nextProtocol } from "../common/protocol-numbering";
import {
  decideConversationRouting,
  type RoutingMember,
  type RoutingMode,
} from "./conversation-routing-policy";

type Presence = (tenantId: string, membershipIds: string[]) => Promise<Set<string>>;
/** Caller must hold the contact lock before invoking this function. No external side effects. */
export async function applyConversationRouting(
  tx: Prisma.TransactionClient,
  tenantId: string,
  conversationId: string,
  presence: Presence,
  now = new Date(),
) {
  const rows = await tx.$queryRaw<
    Array<{
      id: string;
      contactId: string;
      departmentId: string | null;
      connectionId: string | null;
      assignedMembershipId: string | null;
      protocol: string | null;
      status: string;
    }>
  >(
    Prisma.sql`SELECT id,"contactId","departmentId","connectionId","assignedMembershipId",protocol,status FROM conversations WHERE "tenantId"=${tenantId} AND id=${conversationId} AND "archivedAt" IS NULL AND "conversationType"='DIRECT' FOR UPDATE`,
  );
  const conversation = rows[0];
  if (
    !conversation ||
    conversation.status === "FECHADA" ||
    (conversation.protocol && conversation.assignedMembershipId)
  )
    return null;
  if (!conversation.connectionId) return null;
  const contact = await tx.contact.findFirst({
    where: { tenantId, id: conversation.contactId, active: true, archivedAt: null },
    select: { id: true },
  });
  if (!contact) return null;
  const connection = await tx.messagingConnection.findFirst({
    where: {
      id: conversation.connectionId,
      tenantId,
      archivedAt: null,
      serviceEnabled: true,
      status: { not: "REMOVED" },
    },
    select: { id: true },
  });
  if (!connection) return null;
  try {
    await assertProductConnectionUse(tx, tenantId, conversation.connectionId, "chat");
  } catch (error) {
    if (error instanceof ForbiddenException) return null;
    throw error;
  }
  const [preference] = await tx.$queryRaw<
    Array<{ preferredMembershipId: string | null; allowVacationSubstitution: boolean }>
  >(
    Prisma.sql`SELECT "preferredMembershipId","allowVacationSubstitution" FROM contact_routing_preferences WHERE "tenantId"=${tenantId} AND "contactId"=${conversation.contactId}`,
  );
  const departments = conversation.departmentId
    ? await tx.$queryRaw<Array<{ id: string; active: boolean; connected: boolean }>>(
        Prisma.sql`SELECT d.id,d.active,EXISTS(SELECT 1 FROM department_messaging_connections dc WHERE dc."tenantId"=d."tenantId" AND dc."departmentId"=d.id AND dc."connectionId"=${conversation.connectionId}) AS connected FROM departments d WHERE d."tenantId"=${tenantId} AND d.id=${conversation.departmentId} FOR UPDATE`,
      )
    : [];
  const departmentEligible = Boolean(departments[0]?.active && departments[0]?.connected);
  const policies = conversation.departmentId
    ? await tx.$queryRaw<
        Array<{ mode: RoutingMode; onlineOnly: boolean; cursorMembershipId: string | null }>
      >(
        Prisma.sql`SELECT mode,"onlineOnly","cursorMembershipId" FROM department_routing_policies WHERE "tenantId"=${tenantId} AND "departmentId"=${conversation.departmentId}`,
      )
    : [];
  const policy = policies[0];
  if (!preference?.preferredMembershipId && !policy) {
    const released = await tx.$executeRaw(
      Prisma.sql`UPDATE conversation_routing_states SET "preferredMembershipId"=NULL,"substituteMembershipId"=NULL,reason='free',"preservePreferredSignature"=false,"coverageStartedAt"=NULL,"coverageEndsAt"=NULL,version=version+1,"updatedAt"=NOW() WHERE "tenantId"=${tenantId} AND "conversationId"=${conversationId} AND ("preferredMembershipId" IS NOT NULL OR "substituteMembershipId" IS NOT NULL)`,
    );
    if (released)
      await tx.$executeRaw(
        Prisma.sql`INSERT INTO conversation_routing_history(id,"tenantId",source,"targetType","targetId",action,"after") VALUES(${randomUUID()},${tenantId},'system','conversation',${conversationId},'preference-released',${JSON.stringify({ preferredMembershipId: null })}::jsonb)`,
      );
    return null;
  }
  const participants = conversation.departmentId
    ? await tx.$queryRaw<Array<{ membershipId: string }>>(
        Prisma.sql`SELECT "membershipId" FROM department_routing_participants WHERE "tenantId"=${tenantId} AND "departmentId"=${conversation.departmentId} ORDER BY position`,
      )
    : [];
  const vacations = await tx.$queryRaw<
    Array<{
      membershipId: string;
      startsAt: Date;
      endsAt: Date;
      substituteMembershipId: string | null;
      redirectNewConversations: boolean;
      preservePreferredSignature: boolean;
    }>
  >(
    Prisma.sql`SELECT "membershipId","startsAt","endsAt","substituteMembershipId","redirectNewConversations","preservePreferredSignature" FROM membership_vacation_plans WHERE "tenantId"=${tenantId} AND enabled=true AND "startsAt"<=${now} AND "endsAt">=${now}`,
  );
  const preferredVacation = vacations.find(
    (plan) => plan.membershipId === preference?.preferredMembershipId,
  );
  const ids = [
    ...new Set([
      ...participants.map((item) => item.membershipId),
      ...(preference?.preferredMembershipId ? [preference.preferredMembershipId] : []),
      ...(preferredVacation?.substituteMembershipId
        ? [preferredVacation.substituteMembershipId]
        : []),
    ]),
  ].sort();
  if (ids.length) {
    await tx.$queryRaw(
      Prisma.sql`SELECT m.id FROM tenant_memberships m JOIN users u ON u.id=m."userId" JOIN roles r ON r.id=m."roleId" AND r."tenantId"=m."tenantId" WHERE m."tenantId"=${tenantId} AND m.id IN (${Prisma.join(ids)}) ORDER BY m.id FOR SHARE OF m,u,r`,
    );
    if (conversation.departmentId)
      await tx.$queryRaw(
        Prisma.sql`SELECT id FROM department_memberships WHERE "tenantId"=${tenantId} AND "departmentId"=${conversation.departmentId} AND "membershipId" IN (${Prisma.join(ids)}) ORDER BY "membershipId" FOR SHARE`,
      );
  }
  const licensed = await licensedChatRoutingMembers(tx, tenantId, ids);
  const memberships = ids.length
    ? await tx.tenantMembership.findMany({
        where: { tenantId, id: { in: ids }, status: "ACTIVE", user: { status: "ACTIVE" } },
        include: { role: { include: { permissions: true } }, departments: true },
      })
    : [];
  const online = await presence(tenantId, ids);
  const counts = ids.length
    ? await tx.conversation.groupBy({
        by: ["assignedMembershipId"],
        where: {
          tenantId,
          assignedMembershipId: { in: ids },
          status: { not: ConversationStatus.FECHADA },
          archivedAt: null,
        },
        _count: { _all: true },
      })
    : [];
  const members: RoutingMember[] = memberships.map((member) => {
    const hasScope =
      member.role.key === "tenant_admin" ||
      Boolean(
        conversation.connectionId &&
        (roleConnectionIds(member.role) ?? []).includes(conversation.connectionId) &&
        (!conversation.departmentId ||
          roleChatScopes(member.role).some(
            (scope) =>
              scope.connectionId === conversation.connectionId &&
              scope.departmentIds.includes(conversation.departmentId!),
          )),
      );
    const vacation = vacations.find((plan) => plan.membershipId === member.id);
    return {
      id: member.id,
      tenantId,
      eligible:
        departmentEligible &&
        licensed.has(member.id) &&
        hasScope &&
        effectivePermissions(member.role).includes("messages.send") &&
        Boolean(
          conversation.departmentId &&
          member.departments.some((link) => link.departmentId === conversation.departmentId),
        ),
      online: online.has(member.id),
      activeCount: counts.find((item) => item.assignedMembershipId === member.id)?._count._all ?? 0,
      ...(vacation
        ? {
            vacation: {
              start: vacation.startsAt.getTime(),
              end: vacation.endsAt.getTime(),
              substituteId: vacation.substituteMembershipId,
              redirect: true,
              preserveSignature: vacation.preservePreferredSignature,
            },
          }
        : {}),
    };
  });
  const decision = decideConversationRouting({
    tenantId,
    now: now.getTime(),
    mode: policy?.mode ?? "free",
    onlineOnly: policy?.onlineOnly ?? false,
    participants: participants.map((item) => item.membershipId),
    cursor: policy?.cursorMembershipId ?? null,
    members,
    preferredId: preference?.preferredMembershipId ?? null,
    allowSubstitution: Boolean(preference?.preferredMembershipId),
    current: {
      started: Boolean(conversation.protocol),
      assignedId: conversation.assignedMembershipId,
    },
  });
  if (decision.reason === "preserved") return null;
  const previousState = await readConversationRoutingState(tx, tenantId, conversationId);
  const nextSubstitute = decision.reason === "substitution" ? decision.assigneeId : null;
  if (
    previousState &&
    conversation.assignedMembershipId === decision.assigneeId &&
    previousState.reason === decision.reason &&
    previousState.preferredMembershipId === (preference?.preferredMembershipId ?? null) &&
    previousState.substituteMembershipId === nextSubstitute &&
    previousState.preservePreferredSignature === Boolean(decision.signatureId)
  )
    return null;
  const protocol = decision.assigneeId
    ? (conversation.protocol ?? (await nextProtocol(tx, tenantId, ProtocolModule.CHAT)).protocol)
    : conversation.protocol;
  const updated = await tx.conversation.update({
    where: { tenantId_id: { tenantId, id: conversationId } },
    data: {
      assignedMembershipId: decision.assigneeId,
      status: decision.assigneeId ? ConversationStatus.EM_ANDAMENTO : ConversationStatus.ABERTA,
      protocol,
    },
  });
  if (policy && decision.reason === "sequential")
    await tx.$executeRaw(
      Prisma.sql`UPDATE department_routing_policies SET "cursorMembershipId"=${decision.nextCursor},"updatedAt"=NOW() WHERE "tenantId"=${tenantId} AND "departmentId"=${conversation.departmentId}`,
    );
  await tx.$executeRaw(Prisma.sql`INSERT INTO conversation_routing_states ("tenantId","conversationId","preferredMembershipId","substituteMembershipId",reason,"preservePreferredSignature","coverageStartedAt","coverageEndsAt","updatedAt")
    VALUES (${tenantId},${conversationId},${preference?.preferredMembershipId ?? null},${decision.reason === "substitution" ? decision.assigneeId : null},${decision.reason},${Boolean(decision.signatureId)},${decision.reason === "substitution" ? preferredVacation!.startsAt : null},${decision.reason === "substitution" ? preferredVacation!.endsAt : null},NOW())
    ON CONFLICT ("tenantId","conversationId") DO UPDATE SET "preferredMembershipId"=EXCLUDED."preferredMembershipId","substituteMembershipId"=EXCLUDED."substituteMembershipId",reason=EXCLUDED.reason,"preservePreferredSignature"=EXCLUDED."preservePreferredSignature","coverageStartedAt"=EXCLUDED."coverageStartedAt","coverageEndsAt"=EXCLUDED."coverageEndsAt",version=conversation_routing_states.version+1,"updatedAt"=NOW()`);
  await tx.$executeRaw(
    Prisma.sql`INSERT INTO conversation_routing_history(id,"tenantId",source,"targetType","targetId",action,"before","after") VALUES(${randomUUID()},${tenantId},'system','conversation',${conversationId},'automatic',${JSON.stringify({ assignedMembershipId: conversation.assignedMembershipId, protocol: conversation.protocol })}::jsonb,${JSON.stringify(decision)}::jsonb)`,
  );
  return updated;
}
