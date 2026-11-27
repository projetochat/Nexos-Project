import { Injectable } from "@nestjs/common";
import type { Prisma } from "../generated/prisma";
import {
  prepareBotInbound,
  advanceBotInbound,
  assertBotMessageDispatch,
  stopBotRun,
  type BotInboundContext,
} from "./bot-flow-runtime";
/** Admission remains off until the reviewed DEV migration/profile/runtime cohort is active. */
@Injectable()
export class BotFlowRuntime {
  get enabled() {
    return process.env.TRIXUS_BOT_FLOWS_ENABLED === "true";
  }
  prepare(tx: Prisma.TransactionClient, input: BotInboundContext) {
    return this.enabled
      ? prepareBotInbound(tx, input)
      : Promise.resolve({ suppressAutomaticReply: false, advance: false });
  }
  advance(
    tx: Prisma.TransactionClient,
    input: BotInboundContext & { messageId: string; answer: string; now: Date },
  ) {
    return this.enabled ? advanceBotInbound(tx, input) : Promise.resolve(undefined);
  }
  stop(tx: Prisma.TransactionClient, tenantId: string, conversationId: string) {
    return this.enabled ? stopBotRun(tx, tenantId, conversationId) : Promise.resolve();
  }
  dispatch(
    tx: Prisma.TransactionClient,
    tenantId: string,
    conversationId: string,
    connectionId: string,
    clientMessageId: string,
  ) {
    if (!clientMessageId.startsWith("bot:")) return Promise.resolve();
    if (!this.enabled)
      throw new Error("A execução do fluxo está indisponível; mensagem preservada sem envio.");
    return assertBotMessageDispatch(tx, tenantId, conversationId, connectionId, clientMessageId);
  }
}
