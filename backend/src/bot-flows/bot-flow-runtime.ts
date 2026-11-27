import { PlanEntitlementService } from "../platform/plan-entitlement.service";
import { ForbiddenException } from "@nestjs/common";
import { Prisma, MessageDirection, MessageType, MessageStatus } from "../generated/prisma";
import { assertProductConnectionUse } from "../platform/product-connection-license.service";
import { OUTBOX_MESSAGING_OUTBOUND_REQUESTED } from "../queue/messaging-outbound.queue";
import { advanceBotFlow, type BotFlowCursor } from "./bot-flow-engine";
import type { BotFlowGraph } from "./bot-flow-policy";

type Run = {
  release_id: string;
  cursor: BotFlowCursor | null;
  status: string;
  graph: BotFlowGraph;
};
export type BotInboundContext = {
  tenantId: string;
  conversationId: string;
  connectionId: string;
  createdConversation: boolean;
};
/** Caller holds the tenant/contact/conversation admission locks. No external effects occur here. */
export async function prepareBotInbound(tx: Prisma.TransactionClient, input: BotInboundContext) {
  const { tenantId, conversationId, connectionId } = input;
  await tx.$queryRaw(
    Prisma.sql`SELECT id FROM conversations WHERE "tenantId"=${tenantId} AND id=${conversationId} FOR UPDATE`,
  );
  const [binding] = await tx.$queryRaw<Array<{ release_id: string; flow_id: string }>>(
    Prisma.sql`SELECT b.release_id,p.flow_id FROM trixus_chat_bot.bindings b JOIN trixus_chat_bot.releases p ON p.tenant_id=b.tenant_id AND p.id=b.release_id WHERE b.tenant_id=${tenantId} AND b.connection_id=${connectionId} AND b.active=true`,
  );
  const [run] = await tx.$queryRaw<Array<{ status: string; release_id: string; flow_id: string }>>(
    Prisma.sql`SELECT r.status,r.release_id,p.flow_id FROM trixus_chat_bot.runs r JOIN trixus_chat_bot.releases p ON p.tenant_id=r.tenant_id AND p.id=r.release_id WHERE r.tenant_id=${tenantId} AND r.conversation_id=${conversationId} FOR UPDATE OF r`,
  );
  if (!binding) {
    if (run)
      await tx.$executeRaw(
        Prisma.sql`UPDATE trixus_chat_bot.runs SET status='STOPPED',updated_at=CURRENT_TIMESTAMP WHERE tenant_id=${tenantId} AND conversation_id=${conversationId} AND status IN('READY','WAITING')`,
      );
    return { suppressAutomaticReply: false, advance: false };
  }
  if (run && run.flow_id !== binding.flow_id) {
    await stopBotRun(tx, tenantId, conversationId);
    return { suppressAutomaticReply: true, advance: false };
  }
  if (!run && input.createdConversation) {
    await new PlanEntitlementService(tx as never).assertFeature(tenantId, "chat");
    await assertProductConnectionUse(tx, tenantId, connectionId, "chat");
    await tx.$executeRaw(
      Prisma.sql`INSERT INTO trixus_chat_bot.runs(tenant_id,conversation_id,release_id,status)VALUES(${tenantId},${conversationId},${binding.release_id},'READY')`,
    );
    return { suppressAutomaticReply: true, advance: true };
  }
  return {
    suppressAutomaticReply: true,
    advance: run?.status === "WAITING" || run?.status === "READY",
  };
}
/** Cursor, inbound idempotency marker, messages and outbox commit or roll back together. */
export async function advanceBotInbound(
  tx: Prisma.TransactionClient,
  input: BotInboundContext & { messageId: string; answer: string; now: Date },
) {
  const { tenantId, conversationId, connectionId } = input;
  const [conversation] = await tx.$queryRaw<
    Array<{
      assignedMembershipId: string | null;
      status: string;
      externalChatId: string | null;
      isGroup: boolean;
    }>
  >(
    Prisma.sql`SELECT "assignedMembershipId",status,"externalChatId","isGroup" FROM conversations WHERE "tenantId"=${tenantId} AND id=${conversationId} FOR UPDATE`,
  );
  if (
    !conversation ||
    conversation.isGroup ||
    conversation.status === "FECHADA" ||
    conversation.assignedMembershipId
  ) {
    await tx.$executeRaw(
      Prisma.sql`UPDATE trixus_chat_bot.runs SET status='STOPPED',updated_at=CURRENT_TIMESTAMP WHERE tenant_id=${tenantId} AND conversation_id=${conversationId} AND status IN('READY','WAITING')`,
    );
    return;
  }
  const [run] = await tx.$queryRaw<Run[]>(
    Prisma.sql`SELECT r.release_id,r.cursor,r.status,p.graph FROM trixus_chat_bot.runs r JOIN trixus_chat_bot.releases p ON p.tenant_id=r.tenant_id AND p.id=r.release_id JOIN trixus_chat_bot.bindings b ON b.tenant_id=r.tenant_id AND b.connection_id=${connectionId} AND b.active=true AND EXISTS(SELECT 1 FROM trixus_chat_bot.releases bound WHERE bound.tenant_id=b.tenant_id AND bound.id=b.release_id AND bound.flow_id=p.flow_id) WHERE r.tenant_id=${tenantId} AND r.conversation_id=${conversationId} AND r.status IN('READY','WAITING') FOR UPDATE OF r`,
  );
  if (!run) return;
  const inserted = await tx.$executeRaw(
    Prisma.sql`INSERT INTO trixus_chat_bot.events(tenant_id,message_id,conversation_id)VALUES(${tenantId},${input.messageId},${conversationId}) ON CONFLICT(tenant_id,message_id)DO NOTHING`,
  );
  if (!inserted) return;
  await new PlanEntitlementService(tx as never).assertFeature(tenantId, "chat");
  await assertProductConnectionUse(tx, tenantId, connectionId, "chat");
  let next: ReturnType<typeof advanceBotFlow>;
  try {
    next = advanceBotFlow(
      run.graph,
      run.cursor ?? undefined,
      run.cursor?.waitingForAnswer ? input.answer : undefined,
    );
  } catch {
    await tx.$executeRaw(
      Prisma.sql`UPDATE trixus_chat_bot.runs SET status='FAILED',updated_at=CURRENT_TIMESTAMP WHERE tenant_id=${tenantId} AND conversation_id=${conversationId}`,
    );
    await tx.$executeRaw(
      Prisma.sql`UPDATE trixus_chat_bot.events SET status='FAILED',completed_at=CURRENT_TIMESTAMP WHERE tenant_id=${tenantId} AND message_id=${input.messageId}`,
    );
    return { failed: true, transferred: false };
  }
  const transfers = next.effects.filter((effect) => effect.kind === "transfer");
  for (const effect of transfers) {
    const department = await tx.department.findFirst({
      where: {
        tenantId,
        id: effect.departmentId,
        active: true,
        connections: { some: { tenantId, connectionId } },
      },
      select: { id: true },
    });
    if (!department)
      throw new ForbiddenException("O departamento do fluxo não está mais disponível.");
  }
  const previous = await tx.message.findFirst({
    where: { tenantId, conversationId, direction: MessageDirection.OUTBOUND },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { createdAt: true },
  });
  let timestamp = Math.max(input.now.getTime(), (previous?.createdAt.getTime() ?? 0) + 1);
  const messages: Array<{ id: string; content: string; createdAt: Date }> = [];
  for (const [index, effect] of next.effects.entries()) {
    if (effect.kind === "transfer") {
      await tx.conversation.update({
        where: { tenantId_id: { tenantId, id: conversationId } },
        data: { departmentId: effect.departmentId },
      });
      continue;
    }
    const createdAt = new Date(timestamp++);
    const message = await tx.message.create({
      data: {
        tenantId,
        conversationId,
        connectionId,
        direction: MessageDirection.OUTBOUND,
        type: MessageType.TEXT,
        status: MessageStatus.QUEUED,
        content: effect.text,
        providerChatId: conversation.externalChatId,
        clientMessageId: `bot:${run.release_id}:${input.messageId}:${index}`,
        providerStatus: "bot_queued",
        queuedAt: createdAt,
        createdAt,
      },
    });
    messages.push({ id: message.id, content: effect.text, createdAt });
    await tx.outboxEvent.create({
      data: {
        tenantId,
        type: OUTBOX_MESSAGING_OUTBOUND_REQUESTED,
        aggregateId: message.id,
        payload: { tenantId, messageId: message.id },
      },
    });
  }
  await tx.$executeRaw(
    Prisma.sql`UPDATE trixus_chat_bot.runs SET cursor=${JSON.stringify(next.cursor)}::jsonb,status=${next.status === "waiting" ? "WAITING" : "COMPLETED"},revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE tenant_id=${tenantId} AND conversation_id=${conversationId}`,
  );
  await tx.$executeRaw(
    Prisma.sql`UPDATE trixus_chat_bot.events SET status='COMPLETED',completed_at=CURRENT_TIMESTAMP WHERE tenant_id=${tenantId} AND message_id=${input.messageId}`,
  );
  return { transferred: transfers.length > 0, messages };
}
/** Rechecked under conversation lock at both outbound claim and provider boundary. */
export async function assertBotMessageDispatch(
  tx: Prisma.TransactionClient,
  tenantId: string,
  conversationId: string,
  connectionId: string,
  clientMessageId: string,
) {
  const [state] = await tx.$queryRaw<
    Array<{
      status: string;
      assignedMembershipId: string | null;
      handoff_membership_id: string | null;
      bound: boolean;
    }>
  >(
    Prisma.sql`SELECT r.status,r.handoff_membership_id,c."assignedMembershipId",EXISTS(SELECT 1 FROM trixus_chat_bot.bindings b WHERE b.tenant_id=r.tenant_id AND b.connection_id=${connectionId} AND b.active=true AND EXISTS(SELECT 1 FROM trixus_chat_bot.releases current_release JOIN trixus_chat_bot.releases run_release ON run_release.tenant_id=current_release.tenant_id AND run_release.flow_id=current_release.flow_id WHERE current_release.tenant_id=b.tenant_id AND current_release.id=b.release_id AND run_release.id=r.release_id)) AS bound FROM conversations c JOIN trixus_chat_bot.runs r ON r.tenant_id=c."tenantId" AND r.conversation_id=c.id WHERE c."tenantId"=${tenantId} AND c.id=${conversationId} AND c.status<>'FECHADA' AND c."isGroup"=false AND c."archivedAt" IS NULL AND ${clientMessageId} LIKE 'bot:'||r.release_id||':%' FOR UPDATE OF c`,
  );
  if (
    !state ||
    !state.bound ||
    state.status === "STOPPED" ||
    state.status === "FAILED" ||
    (state.assignedMembershipId && state.assignedMembershipId !== state.handoff_membership_id)
  )
    throw new ForbiddenException(
      "O fluxo foi interrompido ou a conversa está sob atendimento humano.",
    );
  await new PlanEntitlementService(tx as never).assertFeature(tenantId, "chat");
  await assertProductConnectionUse(tx, tenantId, connectionId, "chat");
}

/** Human intervention is durable; a later unassignment must not resume a stopped flow. */
export async function stopBotRun(
  tx: Prisma.TransactionClient,
  tenantId: string,
  conversationId: string,
) {
  await tx.$executeRaw(
    Prisma.sql`UPDATE trixus_chat_bot.runs SET status='STOPPED',updated_at=CURRENT_TIMESTAMP WHERE tenant_id=${tenantId} AND conversation_id=${conversationId} AND status<>'STOPPED'`,
  );
}
