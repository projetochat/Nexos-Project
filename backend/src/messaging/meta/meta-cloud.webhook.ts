import { BadRequestException } from "@nestjs/common";
import type { InboundMessageEvent, MessageStatusEvent } from "../messaging.contracts";
import { sanitizeReaction } from "../reaction-emoji";
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new BadRequestException("Webhook Meta inválido.");
  return value as Record<string, unknown>;
}
function field(value: unknown, key: string): unknown {
  return value !== null && typeof value === "object"
    ? (value as Record<string, unknown>)[key]
    : undefined;
}
function array(value: unknown, max: number): unknown[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > max)
    throw new BadRequestException("Webhook Meta inválido.");
  return value;
}
function text(value: unknown, max = 512) {
  if (typeof value !== "string" || !value || value.length > max)
    throw new BadRequestException("Campo Meta inválido.");
  return value;
}
function time(value: unknown) {
  if (typeof value !== "string" || !/^\d{1,12}$/.test(value))
    throw new BadRequestException("Data Meta inválida.");
  const date = new Date(Number(value) * 1000);
  if (!Number.isFinite(date.getTime())) throw new BadRequestException("Data Meta inválida.");
  return date;
}
export type MetaReaction = {
  providerOriginConnectionId?: string;
  tenantId: string;
  connectionId: string;
  providerMessageId: string;
  providerReactionId: string;
  emoji: string | null;
  actorExternalId: string;
  actorName: string | null;
  occurredAt: Date;
};
/** Pure translation; the caller must first verify the raw signature and dispatch saved App/number bindings. */
export function translateMetaWebhook(
  payload: unknown,
  binding: { tenantId: string; connectionId: string; phoneNumberId: string; wabaId: string },
) {
  const root = object(payload);
  if (root.object !== "whatsapp_business_account")
    throw new BadRequestException("Webhook Meta inválido.");
  const messages: InboundMessageEvent[] = [],
    statuses: MessageStatusEvent[] = [],
    reactions: MetaReaction[] = [];
  for (const rawEntry of array(root.entry, 100)) {
    const entry = object(rawEntry);
    if (String(entry.id) !== binding.wabaId) throw new BadRequestException("WABA divergente.");
    for (const rawChange of array(entry.changes, 100)) {
      const change = object(rawChange);
      if (change.field !== "messages") continue;
      const v = object(change.value);
      if (String(object(v.metadata).phone_number_id) !== binding.phoneNumberId)
        throw new BadRequestException("Número Meta divergente.");
      const contacts = array(v.contacts, 1000).map(object);
      for (const raw of array(v.messages, 1000)) {
        const m = object(raw);
        if (messages.length + reactions.length >= 1000)
          throw new BadRequestException("Webhook Meta excede o limite.");
        const id = text(m.id),
          from = text(m.from, 15),
          occurredAt = time(m.timestamp);
        if (!/^\d{7,15}$/.test(from)) throw new BadRequestException("Remetente Meta inválido.");
        const profile = contacts.find((c) => c.wa_id === from)?.profile;
        const displayName =
          profile && typeof object(profile).name === "string"
            ? String(object(profile).name).slice(0, 200)
            : null;
        if (m.type === "reaction") {
          const reaction = object(m.reaction);
          reactions.push({
            tenantId: binding.tenantId,
            connectionId: binding.connectionId,
            providerOriginConnectionId: binding.connectionId,
            providerMessageId: text(reaction.message_id),
            providerReactionId: id,
            emoji: sanitizeReaction(
              reaction.emoji === undefined || reaction.emoji === ""
                ? null
                : (reaction.emoji as string),
            ),
            actorExternalId: from,
            actorName: displayName,
            occurredAt,
          });
          continue;
        }
        let content: string | null = null;
        let media: InboundMessageEvent["media"] = null;
        let type: InboundMessageEvent["type"] = "TEXT";
        let sticker = false;
        if (m.type === "text") content = text(object(m.text).body, 65536);
        else if (m.type === "button") {
          const button = object(m.button);
          content = text(button.text ?? button.payload, 65536);
        } else if (m.type === "interactive") {
          const interactive = object(m.interactive);
          content = text(
            field(interactive.button_reply, "title") ??
              field(interactive.list_reply, "title") ??
              field(interactive.nfm_reply, "body") ??
              "[Resposta interativa]",
            65536,
          );
        } else if (
          typeof m.type === "string" &&
          ["image", "audio", "video", "document", "sticker"].includes(m.type)
        ) {
          const attachment = object(m[m.type]);
          const mediaId = text(attachment.id, 30);
          if (!/^\d{5,30}$/.test(mediaId)) throw new BadRequestException("Mídia Meta inválida.");
          type = (
            {
              image: "IMAGE",
              audio: "AUDIO",
              video: "VIDEO",
              document: "DOCUMENT",
              sticker: "IMAGE",
            } as const
          )[m.type as "image"];
          sticker = m.type === "sticker";
          content =
            typeof attachment.caption === "string" ? attachment.caption.slice(0, 65536) : null;
          media = {
            mimetype:
              typeof attachment.mime_type === "string" ? attachment.mime_type.slice(0, 200) : null,
            fileName:
              typeof attachment.filename === "string" ? attachment.filename.slice(0, 255) : null,
            sha256: typeof attachment.sha256 === "string" ? attachment.sha256 : null,
          };
          messages.push({
            tenantId: binding.tenantId,
            connectionId: binding.connectionId,
            providerOriginConnectionId: binding.connectionId,
            externalMessageId: id,
            externalChatId: from,
            conversationType: "DIRECT",
            fromMe: false,
            sender: { phone: from, normalizedPhone: from, displayName },
            type,
            content,
            media,
            sticker,
            occurredAt,
            quotedProviderMessageId:
              typeof field(m.context, "id") === "string"
                ? (field(m.context, "id") as string)
                : null,
            metadata: { remoteJid: from, identitySource: "meta-cloud", mediaRef: mediaId },
          });
          continue;
        } else if (m.type === "contacts") {
          content = array(m.contacts, 100)
            .map((raw) => {
              const c = object(raw);
              return [
                object(c.name).formatted_name,
                ...array(c.phones, 100).map((p) => text(object(p).phone, 100)),
              ]
                .filter((x) => typeof x === "string")
                .join("\n");
            })
            .join("\n\n");
        } else if (m.type === "location") {
          const location = object(m.location);
          if (
            typeof location.latitude !== "number" ||
            typeof location.longitude !== "number" ||
            !Number.isFinite(location.latitude) ||
            !Number.isFinite(location.longitude) ||
            Math.abs(location.latitude) > 90 ||
            Math.abs(location.longitude) > 180
          )
            throw new BadRequestException("Localização Meta inválida.");
          content = `Localização: ${location.latitude}, ${location.longitude}`;
        } else content = "[Mensagem de tipo ainda não suportado pela API Oficial]";
        messages.push({
          tenantId: binding.tenantId,
          connectionId: binding.connectionId,
          providerOriginConnectionId: binding.connectionId,
          externalMessageId: id,
          externalChatId: from,
          conversationType: "DIRECT",
          fromMe: false,
          sender: { phone: from, normalizedPhone: from, displayName },
          type,
          content,
          occurredAt,
          quotedProviderMessageId:
            typeof field(m.context, "id") === "string" ? (field(m.context, "id") as string) : null,
          metadata: { remoteJid: from, identitySource: "meta-cloud" },
        });
      }
      for (const raw of array(v.statuses, 1000)) {
        const s = object(raw);
        const status = (
          { sent: "SENT", delivered: "DELIVERED", read: "READ", failed: "FAILED" } as const
        )[s.status as "sent"];
        if (!status) continue;
        if (statuses.length >= 1000) throw new BadRequestException("Webhook Meta excede o limite.");
        statuses.push({
          tenantId: binding.tenantId,
          connectionId: binding.connectionId,
          providerOriginConnectionId: binding.connectionId,
          providerMessageId: text(s.id),
          status,
          occurredAt: time(s.timestamp),
        });
      }
    }
  }
  return { messages, statuses, reactions };
}
