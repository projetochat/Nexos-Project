import type { ConversationQueueTab } from "./conversation-queue-scope";

export const WAITING_QUEUE_IDS = [
  "ativas",
  "standby",
  "fila",
  "leads",
] as const satisfies readonly ConversationQueueTab[];
export type WaitingLimits = {
  enabled: boolean;
  agentMinutes: number | null;
  supervisionMinutes: number | null;
};
export type ChatWaitingConfiguration = {
  enabled: boolean;
  popupIntervalMinutes: number | null;
  queues: Record<ConversationQueueTab, WaitingLimits>;
};
export function defaultChatWaitingConfiguration(): ChatWaitingConfiguration {
  return {
    enabled: false,
    popupIntervalMinutes: 30,
    queues: Object.fromEntries(
      WAITING_QUEUE_IDS.map((id) => [
        id,
        { enabled: false, agentMinutes: null, supervisionMinutes: null },
      ]),
    ) as ChatWaitingConfiguration["queues"],
  };
}
const minute = (v: unknown): v is number =>
  Number.isSafeInteger(v) && Number(v) > 0 && Number(v) <= 2147483647;
const object = (v: unknown): v is Record<string, unknown> =>
  Boolean(v) && typeof v === "object" && !Array.isArray(v);
export function validateChatWaitingConfiguration(input: unknown): ChatWaitingConfiguration {
  if (
    !object(input) ||
    Object.keys(input).some((k) => !["enabled", "popupIntervalMinutes", "queues"].includes(k)) ||
    typeof input.enabled !== "boolean" ||
    !object(input.queues)
  )
    throw new Error("Configuração de Clientes em Espera inválida.");
  if (
    Object.keys(input.queues).length !== WAITING_QUEUE_IDS.length ||
    WAITING_QUEUE_IDS.some((id) => !Object.hasOwn(input.queues as object, id))
  )
    throw new Error("Informe a configuração das quatro abas do Chat.");
  if (input.popupIntervalMinutes !== null && !minute(input.popupIntervalMinutes))
    throw new Error("Informe um intervalo válido para os avisos, em minutos.");
  if (input.enabled && !minute(input.popupIntervalMinutes))
    throw new Error("Intervalo dos avisos é obrigatório ao ativar o monitoramento.");
  const queues = {} as ChatWaitingConfiguration["queues"];
  for (const id of WAITING_QUEUE_IDS) {
    const row = input.queues[id];
    if (
      !object(row) ||
      Object.keys(row).some(
        (k) => !["enabled", "agentMinutes", "supervisionMinutes"].includes(k),
      ) ||
      typeof row.enabled !== "boolean"
    )
      throw new Error("Configuração da aba inválida.");
    for (const value of [row.agentMinutes, row.supervisionMinutes])
      if (value !== null && !minute(value))
        throw new Error("Os tempos devem ser números inteiros positivos em minutos.");
    if (input.enabled && row.enabled) {
      if (!minute(row.agentMinutes) || !minute(row.supervisionMinutes))
        throw new Error("Preencha os dois tempos das abas ativadas.");
      if (row.supervisionMinutes <= row.agentMinutes)
        throw new Error("O tempo da supervisão deve ser maior que o tempo do atendente.");
    }
    queues[id] = {
      enabled: row.enabled,
      agentMinutes: row.agentMinutes as number | null,
      supervisionMinutes: row.supervisionMinutes as number | null,
    };
  }
  if (input.enabled && !WAITING_QUEUE_IDS.some((id) => queues[id].enabled))
    throw new Error("Ative pelo menos uma aba para monitorar Clientes em Espera.");
  return {
    enabled: input.enabled,
    popupIntervalMinutes: input.popupIntervalMinutes as number | null,
    queues,
  };
}
export type WaitingMessageFact = {
  id: string;
  direction: string;
  type: string;
  status: string;
  createdAt: Date;
  sentAt?: Date | null;
  providerAcceptedAt?: Date | null;
};
/** A queued/failed message or an internal note is never proof of a public response. */
export function effectivePublicResponseTime(message: WaitingMessageFact): number | null {
  if (
    message.direction !== "OUTBOUND" ||
    message.type === "SYSTEM" ||
    !["SENT", "DELIVERED", "READ"].includes(message.status)
  )
    return null;
  // Legacy messages without a provider/send timestamp fall back to their persisted timeline.
  const at = (message.sentAt ?? message.providerAcceptedAt ?? message.createdAt).getTime();
  return Number.isFinite(at) ? at : null;
}
/** Derivation includes existing messages and is independent of transfers and popup delivery. */
export function firstUnansweredMessage(
  messages: readonly WaitingMessageFact[],
): WaitingMessageFact | null {
  const lastResponse = messages.reduce(
    (last, message) => Math.max(last, effectivePublicResponseTime(message) ?? -Infinity),
    -Infinity,
  );
  const inbound = messages.filter(
    (message) =>
      message.direction === "INBOUND" &&
      message.type !== "SYSTEM" &&
      Number.isFinite(message.createdAt.getTime()) &&
      message.createdAt.getTime() > lastResponse,
  );
  return (
    inbound.sort(
      (a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id),
    )[0] ?? null
  );
}
export function waitingStage(
  configuration: ChatWaitingConfiguration,
  queue: ConversationQueueTab | null,
  waitingSince: Date | null,
  now: Date,
): "none" | "agent" | "supervision" {
  if (!configuration.enabled || !queue || !waitingSince) return "none";
  const limits = configuration.queues[queue];
  if (!limits.enabled || !minute(limits.agentMinutes) || !minute(limits.supervisionMinutes))
    return "none";
  const elapsed = now.getTime() - waitingSince.getTime();
  if (!Number.isFinite(elapsed) || elapsed < 0) return "none";
  return elapsed >= limits.supervisionMinutes * 60000
    ? "supervision"
    : elapsed >= limits.agentMinutes * 60000
      ? "agent"
      : "none";
}
export function popupIntervalElapsed(
  lastShownAt: Date | null,
  lastRevision: number | null,
  revision: number,
  intervalMinutes: number,
  now: Date,
): boolean {
  return (
    !lastShownAt ||
    lastRevision !== revision ||
    now.getTime() - lastShownAt.getTime() >= intervalMinutes * 60000
  );
}
