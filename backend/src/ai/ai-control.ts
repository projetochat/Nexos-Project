import { assertProductConnectionUse } from "../platform/product-connection-license.service";
import { normalizeAiSettings } from "./ai-capabilities";
import { ConflictException, ForbiddenException } from "@nestjs/common";
import type { Prisma } from "../generated/prisma";
import type { AuthenticatedUser } from "../auth/auth.types";
import { moduleAwarePermissions } from "../auth/effective-permissions";
import {
  roleChatScopes,
  roleConnectionIds,
  roleChatDepartmentIds,
} from "../auth/connection-access";
import { conversationVisibilityWhere } from "../conversations/conversation-visibility";

export async function aiActor(
  tx: Prisma.TransactionClient,
  tenantId: string,
  membershipId: string,
): Promise<AuthenticatedUser> {
  const member = await tx.tenantMembership.findFirst({
    where: {
      tenantId,
      id: membershipId,
      status: "ACTIVE",
      user: { status: "ACTIVE" },
      tenant: { status: { in: ["ACTIVE", "TRIAL"] } },
      role: { active: true, key: { not: "customer_portal" } },
    },
    select: {
      id: true,
      userId: true,
      roleId: true,
      role: {
        select: {
          key: true,
          active: true,
          metadata: true,
          permissions: { select: { permissionId: true } },
        },
      },
      tenant: { select: { featureOverrides: true } },
    },
  });
  if (!member) throw new ForbiddenException("Responsável pela configuração de IA indisponível.");
  const permissions = await moduleAwarePermissions(
    tx,
    tenantId,
    member.tenant.featureOverrides,
    member.role,
    member.id,
  );
  if (
    !["ai_agents.read", "conversations.read", "messages.send"].every((key) =>
      permissions.includes(key as never),
    )
  )
    throw new ForbiddenException("Permissões para atuação da IA indisponíveis.");
  return {
    tenantId,
    membershipId,
    userId: member.userId,
    roleId: member.roleId,
    roleKey: member.role.key,
    platformRole: "USER",
    permissions,
    connectionIds: roleConnectionIds(member.role),
    chatDepartmentIds: roleChatDepartmentIds(member.role),
    chatScopes: roleChatScopes(member.role),
  };
}

export async function retakeAi(
  tx: Prisma.TransactionClient,
  tenantId: string,
  conversationId: string,
  membershipId: string | null,
) {
  await tx.$queryRaw`SELECT id FROM conversations WHERE "tenantId"=${tenantId} AND id=${conversationId} FOR UPDATE`;
  await tx.$queryRaw`SELECT "revision" FROM "ai_conversation_controls" WHERE "tenantId"=${tenantId} AND "conversationId"=${conversationId} FOR UPDATE`;
  const previous = await tx.aiConversationControl.findUnique({
    where: { tenantId_conversationId: { tenantId, conversationId } },
  });
  if (!previous || previous.controller === "HUMAN") return;
  await tx.aiConversationControl.update({
    where: { tenantId_conversationId: { tenantId, conversationId } },
    data: {
      controller: "HUMAN",
      revision: { increment: 1 },
      automaticSuspended: true,
      pendingToken: null,
      pendingUntil: null,
      actorMembershipId: membershipId,
    },
  });
  await tx.conversationRoutingHistory.create({
    data: {
      tenantId,
      actorMembershipId: membershipId,
      source: "ai",
      targetType: "conversation",
      targetId: conversationId,
      action: "ai.human_retake",
      before: { controller: previous.controller, revision: previous.revision },
      after: { controller: "HUMAN", automaticSuspended: true },
    },
    select: { id: true },
  });
}

export async function assertAiDispatch(
  tx: Prisma.TransactionClient,
  message: {
    tenantId: string;
    conversationId: string;
    clientMessageId?: string | null;
  },
) {
  if (!message.clientMessageId?.startsWith("ai-controlled:")) return;
  const revision = Number(message.clientMessageId.split(":")[1]);
  await tx.$queryRaw`SELECT id FROM conversations WHERE "tenantId"=${message.tenantId} AND id=${message.conversationId} FOR SHARE`;
  await tx.$queryRaw`SELECT "revision" FROM "ai_conversation_controls" WHERE "tenantId"=${message.tenantId} AND "conversationId"=${message.conversationId} FOR SHARE`;
  const control = await tx.aiConversationControl.findUnique({
    where: {
      tenantId_conversationId: {
        tenantId: message.tenantId,
        conversationId: message.conversationId,
      },
    },
  });
  if (
    !control ||
    control.revision !== revision ||
    control.controller === "HUMAN" ||
    !control.agentId ||
    !control.actorMembershipId
  )
    throw new ForbiddenException("A IA não controla mais este atendimento.");
  const agent = await tx.aiAgent.findFirst({
    where: {
      tenantId: message.tenantId,
      id: control.agentId,
      module: "CHAT",
      active: true,
      archivedAt: null,
      functionality: { in: ["COPILOT", "ATTENDANT"] },
      connection: { active: true, archivedAt: null },
    },
    select: { id: true, functionality: true },
  });
  if (!agent || agent.functionality !== control.controller)
    throw new ForbiddenException("Agente de IA indisponível.");
  const actor = await aiActor(tx, message.tenantId, control.actorMembershipId);
  const visible = await tx.conversation.findFirst({
    where: {
      tenantId: message.tenantId,
      id: message.conversationId,
      archivedAt: null,
      status: "EM_ANDAMENTO",
      AND: [conversationVisibilityWhere(actor)],
    },
  });
  if (!visible?.connectionId)
    throw new ForbiddenException("Atendimento indisponível para atuação da IA.");
  await assertProductConnectionUse(tx, message.tenantId, visible.connectionId, "chat");
}

/** Called under the conversation lock; arbitration never invokes a provider. */
export async function aiHasInactivityPriority(
  tx: Prisma.TransactionClient,
  tenantId: string,
  conversationId: string,
  connectionId: string,
  latestAt: Date,
  now: Date,
) {
  const control = await tx.aiConversationControl.findUnique({
    where: { tenantId_conversationId: { tenantId, conversationId } },
  });
  if (control?.automaticSuspended && control.controller === "HUMAN") return false;
  const candidates = await tx.aiAgent.findMany({
    where: {
      tenantId,
      module: "CHAT",
      active: true,
      archivedAt: null,
      ...(control?.agentId && control.controller !== "HUMAN"
        ? { id: control.agentId }
        : { functionality: "COPILOT" }),
      connection: { active: true, archivedAt: null },
    },
    take: 100,
  });
  for (const agent of candidates) {
    const settings = normalizeAiSettings(agent.settingsJson);
    const actorId =
      control?.controller !== "HUMAN"
        ? (control?.actorMembershipId ?? agent.configuredByMembershipId)
        : agent.configuredByMembershipId;
    if (!actorId) continue;
    try {
      const actor = await aiActor(tx, tenantId, actorId);
      const visible = await tx.conversation.findFirst({
        where: { tenantId, id: conversationId, AND: [conversationVisibilityWhere(actor)] },
        select: { id: true },
      });
      if (!visible) continue;
    } catch {
      continue;
    }
    if (control?.controller !== "HUMAN" && control?.agentId === agent.id)
      return !control.idleAttemptMessageId && control.failureCount < 3;
    if (
      settings.automaticEnabled &&
      settings.connectionIds.includes(connectionId) &&
      latestAt.getTime() + settings.inactivityMinutes * 60000 <= now.getTime()
    )
      return true;
  }
  return false;
}

export async function assertHumanAiDispatch(
  tx: Prisma.TransactionClient,
  message: { tenantId: string; conversationId: string; authorMembershipId?: string | null },
) {
  if (!message.authorMembershipId) return;
  await tx.$queryRaw`SELECT id FROM conversations WHERE "tenantId"=${message.tenantId} AND id=${message.conversationId} FOR SHARE`;
  await tx.$queryRaw`SELECT "revision" FROM "ai_conversation_controls" WHERE "tenantId"=${message.tenantId} AND "conversationId"=${message.conversationId} FOR SHARE`;
  const state = await tx.aiConversationControl.findUnique({
    where: {
      tenantId_conversationId: {
        tenantId: message.tenantId,
        conversationId: message.conversationId,
      },
    },
  });
  if (state && state.controller !== "HUMAN")
    throw new ForbiddenException("Retome o controle humano antes de enviar esta mensagem.");
}

/** Decide before the existing bot/welcome path; does not generate or send anything. */
export async function aiOwnsIncomingConversation(
  tx: Prisma.TransactionClient,
  tenantId: string,
  conversationId: string,
  connectionId: string,
) {
  const control = await tx.aiConversationControl.findUnique({
    where: { tenantId_conversationId: { tenantId, conversationId } },
  });
  if (control?.automaticSuspended && control.controller === "HUMAN") return false;
  const agents = await tx.aiAgent.findMany({
    where: {
      tenantId,
      module: "CHAT",
      active: true,
      archivedAt: null,
      ...(control && control.controller !== "HUMAN" && control.agentId
        ? { id: control.agentId }
        : {
            functionality: "ATTENDANT",
            settingsJson: { path: ["connectionIds"], array_contains: [connectionId] },
          }),
      connection: { active: true, archivedAt: null },
    },
    select: { id: true, configuredByMembershipId: true, settingsJson: true },
    take: 2,
  });
  for (const agent of agents) {
    const settings = normalizeAiSettings(agent.settingsJson);
    const actorId =
      control && control.controller !== "HUMAN"
        ? control.actorMembershipId
        : agent.configuredByMembershipId;
    if (!actorId || (!settings.departmentId && (!control || control.controller === "HUMAN")))
      continue;
    try {
      const current = await aiActor(tx, tenantId, actorId);
      if (
        await tx.conversation.findFirst({
          where: {
            tenantId,
            id: conversationId,
            status: { notIn: ["FECHADA", "AGUARDANDO"] },
            AND: [conversationVisibilityWhere(current)],
          },
          select: { id: true },
        })
      )
        return true;
    } catch (error) {
      if (!(error instanceof ForbiddenException)) throw error;
    }
  }
  return false;
}
