import { Prisma } from "../generated/prisma";
import type { EvolutionWebhookTranslation } from "./evolution/evolution-webhook.translator";
export const DEFERRED_MESSAGING_EVENT = "messaging.service.deferred";
export type DeferredTranslation = Exclude<
  EvolutionWebhookTranslation,
  { kind: "connection" | "ignored" }
>;
export function restoreDeferredEvent(payload: Prisma.JsonValue): DeferredTranslation {
  const parsed = JSON.parse(JSON.stringify(payload)) as DeferredTranslation;
  if (
    !["inbound", "edit", "delete", "reaction", "status"].includes(parsed?.kind) ||
    !parsed.event
  ) {
    throw new Error("Invalid deferred message event.");
  }
  parsed.event.occurredAt = new Date(parsed.event.occurredAt);
  if (parsed.kind === "inbound" && parsed.event.media?.inlineBody) {
    const serialized = parsed.event.media.inlineBody as unknown as {
      type?: string;
      encoding?: string;
      data: number[] | string;
    };
    if (serialized.encoding === "base64" && typeof serialized.data === "string") {
      if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(serialized.data))
        throw new Error("Invalid deferred inline media.");
      parsed.event.media.inlineBody = Buffer.from(serialized.data, "base64");
    } else if (serialized.type === "Buffer" && Array.isArray(serialized.data)) {
      parsed.event.media.inlineBody = Buffer.from(serialized.data);
    } else throw new Error("Invalid deferred inline media.");
  }
  if (!Number.isFinite(parsed.event.occurredAt.getTime()))
    throw new Error("Invalid deferred event date.");
  return parsed;
}

export function assertDeferredScope(
  translated: DeferredTranslation,
  connection: { id: string; tenantId: string },
) {
  if (
    translated.event.tenantId !== connection.tenantId ||
    translated.event.connectionId !== connection.id
  )
    throw new Error("Deferred event scope mismatch.");
}

export function serializeDeferredEvent(
  translated: EvolutionWebhookTranslation,
): Prisma.InputJsonValue {
  const payload = JSON.parse(JSON.stringify(translated));
  if (translated.kind === "inbound" && translated.event.media?.inlineBody) {
    payload.event.media.inlineBody = {
      encoding: "base64",
      data: translated.event.media.inlineBody.toString("base64"),
    };
  }
  return payload as Prisma.InputJsonValue;
}
