import { Injectable } from "@nestjs/common";
import { MessageStatus, MessageType, MessagingConnectionStatus } from "../../generated/prisma";
import {
  InboundMessageEvent,
  MessageEditEvent,
  MessageDeletionEvent,
  MessageReactionEvent,
  MessageStatusEvent,
} from "../messaging.contracts";
import {
  isGroupRemoteIdentity,
  normalizeRemotePhoneCandidates,
  phoneFromRemoteIdentity,
} from "../messaging-identity";
import type { EvolutionWebhookPayload } from "./evolution.types";

export type EvolutionWebhookTranslation =
  | { kind: "inbound"; event: InboundMessageEvent }
  | { kind: "edit"; event: MessageEditEvent }
  | { kind: "delete"; event: MessageDeletionEvent }
  | { kind: "status"; event: MessageStatusEvent }
  | { kind: "reaction"; event: MessageReactionEvent }
  | {
      kind: "connection";
      instanceName: string;
      status: MessagingConnectionStatus;
      qrCodeBase64?: string | null;
      ownerExternalId?: string | null;
      ownerPhoneNormalized?: string | null;
    }
  | { kind: "ignored"; reason: string };

@Injectable()
export class EvolutionWebhookTranslator {
  translate(
    payload: EvolutionWebhookPayload,
    connection: { tenantId: string; id: string; providerOriginConnectionId?: string },
  ) {
    const event = normalizeEvent(payload.event);
    if (!payload.instance) return { kind: "ignored", reason: "MISSING_INSTANCE" } as const;

    if (event === "messages.upsert") {
      const deletion = this.translateDeletion(payload, connection);
      if (deletion.kind === "delete") return deletion;
      const edit = this.translateEdit(payload, connection);
      if (edit.kind === "edit") return edit;
      return this.translateInbound(payload, connection);
    }
    if (event === "messages.edited") return this.translateEdit(payload, connection);
    if (event === "messages.delete") return this.translateDeletion(payload, connection);
    if (event === "messages.update") {
      const deletion = this.translateDeletion(payload, connection);
      if (deletion.kind === "delete") return deletion;
      const edit = this.translateEdit(payload, connection);
      if (edit.kind === "edit") return edit;
      return this.translateStatus(payload, connection);
    }
    if (event === "send.message.update") {
      const deletion = this.translateDeletion(payload, connection);
      if (deletion.kind === "delete") return deletion;
      const edit = this.translateEdit(payload, connection);
      if (edit.kind === "edit") return edit;
      return this.translateStatus(payload, connection);
    }
    if (event === "connection.update") {
      const ownerExternalId = ownerJid(payload.data);
      return {
        kind: "connection",
        instanceName: payload.instance,
        status: translateConnectionStatus(readString(payload.data, "state")),
        ownerExternalId,
        ownerPhoneNormalized: normalizeOwnerPhone(ownerExternalId),
      } as const;
    }
    if (event === "qrcode.updated") {
      return {
        kind: "connection",
        instanceName: payload.instance,
        status: MessagingConnectionStatus.CONNECTING,
        qrCodeBase64:
          readNestedString(payload.data, ["qrcode", "base64"]) ??
          readString(payload.data, "base64"),
      } as const;
    }
    return { kind: "ignored", reason: "UNSUPPORTED_EVENT" } as const;
  }

  private translateDeletion(
    payload: EvolutionWebhookPayload,
    connection: { tenantId: string; id: string; providerOriginConnectionId?: string },
  ): EvolutionWebhookTranslation {
    const data = payload.data ?? {};
    const protocol =
      readRecord(data, "protocolMessage") ??
      readRecord(unwrapMessage(readRecord(data, "message")) ?? {}, "protocolMessage") ??
      readNestedRecord(data, ["update", "message", "protocolMessage"]);
    const type = String(protocol?.type ?? "").toUpperCase();
    const key = readRecord(protocol ?? {}, "key") ?? readRecord(data, "key");
    const isDeleteEvent = normalizeEvent(payload.event) === "messages.delete";
    const providerMessageId =
      stringValue(key?.id) ?? (isDeleteEvent ? readString(data, "id") : null);
    if (!providerMessageId || !(isDeleteEvent || type === "REVOKE" || type === "0"))
      return { kind: "ignored", reason: "NOT_DELETED" };
    return {
      kind: "delete",
      event: {
        tenantId: connection.tenantId,
        connectionId: connection.id,
        providerOriginConnectionId: connection.providerOriginConnectionId ?? connection.id,
        providerMessageId,
        occurredAt: timestamp(payload),
      },
    };
  }

  private translateInbound(
    payload: EvolutionWebhookPayload,
    connection: { tenantId: string; id: string; providerOriginConnectionId?: string },
  ): EvolutionWebhookTranslation {
    const data = payload.data ?? {};
    const key = readRecord(data, "key");
    const fromMe = key?.fromMe === true;

    const externalMessageId = stringValue(key?.id);
    const remoteJid = stringValue(key?.remoteJid);
    const conversationType = isGroupRemoteIdentity(remoteJid) ? "GROUP" : "DIRECT";
    const participantExternalId =
      conversationType === "GROUP"
        ? (stringValue(key?.participant) ?? readString(data, "participant"))
        : remoteJid;
    const participantIdentity = resolvePhoneIdentity([
      participantExternalId,
      stringValue(key?.participantPn),
      readString(data, "participantPn"),
      payload.sender,
    ]);
    const participantPhone = participantIdentity?.phone ?? null;
    const participantLid = participantExternalId?.endsWith("@lid") ? participantExternalId : null;
    const rawMessage = readRecord(data, "message");
    const message = unwrapMessage(rawMessage);
    const reaction = extractReaction(message);
    if (reaction) {
      return {
        kind: "reaction",
        event: {
          tenantId: connection.tenantId,
          connectionId: connection.id,
          providerOriginConnectionId: connection.providerOriginConnectionId ?? connection.id,
          providerMessageId: reaction.providerMessageId,
          providerReactionId: externalMessageId,
          emoji: reaction.emoji,
          actorExternalId: participantExternalId,
          actorName:
            readString(data, "pushName") ??
            readString(data, "verifiedBizName") ??
            readString(data, "verifiedName"),
          occurredAt: timestamp(payload),
        },
      };
    }
    const content = extractMessageContent(message);
    const media = content.media ? { ...content.media, rawMessage: data } : null;
    const text =
      content.text ??
      content.caption ??
      readNestedString(data, ["message", "conversation"]) ??
      readNestedString(data, ["message", "extendedTextMessage", "text"]);
    const senderIdentity =
      conversationType === "GROUP"
        ? participantIdentity
        : resolvePhoneIdentity([
            remoteJid,
            stringValue(key?.remoteJidAlt),
            stringValue(key?.participantPn),
            readString(data, "senderPn"),
            readString(data, "participantPn"),
            payload.sender,
          ]);
    const phone = senderIdentity?.phone ?? null;
    if (
      !externalMessageId ||
      !remoteJid ||
      !phone ||
      (!text && content.type === MessageType.TEXT)
    ) {
      if (!externalMessageId) return { kind: "ignored", reason: "MISSING_MESSAGE_ID" };
      if (!remoteJid || !phone) return { kind: "ignored", reason: "MISSING_REMOTE_IDENTITY" };
      return { kind: "ignored", reason: "INVALID_PAYLOAD" };
    }
    if (!senderIdentity) return { kind: "ignored", reason: "MISSING_REMOTE_IDENTITY" };
    const normalizedPhoneCandidates = senderIdentity.candidates;
    const fallbackContext = readRecord(data, "contextInfo");
    const context = extractContextInfo(message, fallbackContext);
    const quoted = extractQuoted(message, fallbackContext);

    return {
      kind: "inbound",
      event: {
        tenantId: connection.tenantId,
        connectionId: connection.id,
        providerOriginConnectionId: connection.providerOriginConnectionId ?? connection.id,
        externalMessageId,
        externalChatId: remoteJid,
        conversationType,
        fromMe,
        participantExternalId,
        participantPhone,
        participantLid,
        participantName:
          readString(data, "pushName") ??
          readString(data, "verifiedBizName") ??
          readString(data, "verifiedName"),
        sender: {
          phone,
          normalizedPhone: normalizedPhoneCandidates[0],
          displayName:
            readString(data, "pushName") ??
            readString(data, "verifiedBizName") ??
            readString(data, "verifiedName"),
        },
        type: content.type,
        content: text,
        interactive: content.interactive ?? null,
        forwarded: isForwardedContext(context),
        sticker: content.sticker === true,
        linkPreview: content.linkPreview ?? null,
        media,
        quotedProviderMessageId: quoted.providerMessageId,
        quotedContentPreview: quoted.preview,
        quotedMessageType: quoted.type,
        occurredAt: timestamp(payload),
        metadata: {
          providerInstanceName: payload.instance,
          displayName:
            conversationType === "GROUP"
              ? (readString(data, "groupSubject") ??
                readString(data, "subject") ??
                readNestedString(data, ["group", "subject"]))
              : (readString(data, "pushName") ??
                readString(data, "verifiedBizName") ??
                readString(data, "verifiedName")),
          remoteJid,
          profilePictureUrl: extractProfilePictureUrl(data),
          normalizedPhoneCandidates,
          identitySource: senderIdentity.source,
        },
      },
    };
  }

  private translateStatus(
    payload: EvolutionWebhookPayload,
    connection: { tenantId: string; id: string; providerOriginConnectionId?: string },
  ): EvolutionWebhookTranslation {
    const data = payload.data ?? {};
    const key = readRecord(data, "key");
    const providerMessageId = stringValue(key?.id) ?? readString(data, "id");
    const status = translateMessageStatus(readString(data, "status") ?? readString(data, "update"));
    if (!providerMessageId || !status) return { kind: "ignored", reason: "INVALID_PAYLOAD" };

    return {
      kind: "status",
      event: {
        tenantId: connection.tenantId,
        connectionId: connection.id,
        providerOriginConnectionId: connection.providerOriginConnectionId ?? connection.id,
        providerMessageId,
        status,
        occurredAt: timestamp(payload),
      },
    };
  }

  private translateEdit(
    payload: EvolutionWebhookPayload,
    connection: { tenantId: string; id: string; providerOriginConnectionId?: string },
  ): EvolutionWebhookTranslation {
    const data = payload.data ?? {};
    const key = readRecord(data, "key");
    const envelope =
      readRecord(data, "message") ??
      readNestedRecord(data, ["update", "message"]) ??
      readRecord(data, "editedMessage");
    const protocol =
      readRecord(envelope ?? {}, "protocolMessage") ?? readRecord(data, "protocolMessage");
    const protocolEditedMessage = readRecord(protocol ?? {}, "editedMessage");
    const updateEditedMessage = readNestedRecord(data, ["update", "editedMessage"]);
    const dataEditedMessage = readRecord(data, "editedMessage");
    const envelopeEditedMessage = readRecord(envelope ?? {}, "editedMessage");
    const secretEncryptedMessage =
      readRecord(data, "secretEncryptedMessage") ??
      readRecord(envelope ?? {}, "secretEncryptedMessage");
    const secretTargetKey = readRecord(secretEncryptedMessage ?? {}, "targetMessageKey");
    const secretTargetMessageId =
      stringValue(secretTargetKey?.id) ?? stringValue(secretTargetKey?.ID);
    if (
      normalizeEvent(payload.event) !== "messages.edited" &&
      !protocolEditedMessage &&
      !updateEditedMessage &&
      !dataEditedMessage &&
      !envelopeEditedMessage &&
      !secretTargetMessageId
    ) {
      return { kind: "ignored", reason: "NOT_EDITED_TEXT" };
    }
    const protocolKey = readRecord(protocol ?? {}, "key");
    const updateKey = readNestedRecord(data, ["update", "key"]);
    const providerMessageId =
      secretTargetMessageId ??
      stringValue(protocolKey?.id) ??
      stringValue(updateKey?.id) ??
      stringValue(key?.id) ??
      readString(data, "ID") ??
      readString(data, "messageId") ??
      readString(data, "id");
    const rawMessage =
      protocolEditedMessage ??
      updateEditedMessage ??
      dataEditedMessage ??
      envelopeEditedMessage ??
      envelope;
    const message = unwrapMessage(rawMessage);
    const content = extractMessageContent(message);
    const text = content.text ?? content.caption;
    if (!providerMessageId || (text && content.type !== MessageType.TEXT)) {
      return { kind: "ignored", reason: "NOT_EDITED_TEXT" };
    }
    return {
      kind: "edit",
      event: {
        tenantId: connection.tenantId,
        connectionId: connection.id,
        providerOriginConnectionId: connection.providerOriginConnectionId ?? connection.id,
        providerMessageId,
        content: text ?? null,
        occurredAt: timestamp(payload),
        providerInstanceName: payload.instance,
        remoteJid:
          stringValue(key?.remoteJid) ??
          stringValue(secretTargetKey?.remoteJid) ??
          stringValue(secretTargetKey?.remoteJID) ??
          null,
      },
    };
  }
}

function extractReaction(message: Record<string, unknown> | null) {
  message = unwrapMessage(message);
  if (!message) return null;
  const reaction = readRecord(message, "reactionMessage");
  if (!reaction) return null;
  const key = readRecord(reaction, "key");
  const providerMessageId = stringValue(key?.id);
  if (!providerMessageId) return null;
  const text = readString(reaction, "text");
  return {
    providerMessageId,
    emoji: text && text.length > 0 ? text : null,
  };
}

function extractMessageContent(message: Record<string, unknown> | null): {
  type: Extract<MessageType, "TEXT" | "IMAGE" | "AUDIO" | "VOICE" | "VIDEO" | "DOCUMENT">;
  text?: string | null;
  interactive?: InboundMessageEvent["interactive"];
  sticker?: boolean;
  linkPreview?: InboundMessageEvent["linkPreview"];
  caption?: string | null;
  media?: InboundMessageEvent["media"];
} {
  message = unwrapMessage(message);
  if (!message) return { type: MessageType.TEXT };
  const conversation = stringValue(message.conversation);
  if (conversation) return { type: MessageType.TEXT, text: conversation };
  const contact = readRecord(message, "contactMessage");
  const contactsArray = readRecord(message, "contactsArrayMessage");
  if (contact || contactsArray) {
    const contacts = contact ? [contact] : recordArray(contactsArray?.contacts);
    const vcard = contacts
      .map((item) => readString(item, "vcard"))
      .filter(Boolean)
      .join("\r\n");
    const displayName = contacts
      .map(
        (item) =>
          readString(item, "displayName") ?? contactDisplayName(readString(item, "vcard") ?? ""),
      )
      .filter(Boolean)
      .join(", ");
    return {
      type: MessageType.DOCUMENT,
      text: displayName ? `[contato] ${displayName}` : "[contato]",
      media: vcard
        ? {
            mimetype: "text/vcard",
            fileName: contacts.length > 1 ? "contatos.vcf" : "contato.vcf",
            sizeBytes: Buffer.byteLength(vcard, "utf8"),
            inlineBody: Buffer.from(vcard, "utf8"),
          }
        : null,
    };
  }
  const extended = readRecord(message, "extendedTextMessage");
  const extendedText = readString(extended ?? undefined, "text");
  if (extendedText) {
    return {
      type: MessageType.TEXT,
      text: extendedText,
      linkPreview: extractLinkPreview(extended, extendedText),
    };
  }
  const list = readRecord(message, "listMessage");
  if (list) {
    const interactive = interactiveListData(list);
    return {
      type: MessageType.TEXT,
      text: joinMessageParts([
        readString(list, "title"),
        readString(list, "description") ?? readString(list, "text"),
      ]),
      interactive,
    };
  }
  const listResponse = readRecord(message, "listResponseMessage");
  if (listResponse) {
    const selected = readRecord(listResponse, "singleSelectReply");
    const selectedText =
      readString(listResponse, "title") ??
      readString(listResponse, "description") ??
      readString(selected ?? undefined, "selectedRowId");
    return { type: MessageType.TEXT, text: selectedText };
  }
  const buttonsResponse = readRecord(message, "buttonsResponseMessage");
  if (buttonsResponse) {
    return {
      type: MessageType.TEXT,
      text:
        readString(buttonsResponse, "selectedDisplayText") ??
        readString(buttonsResponse, "selectedButtonId"),
    };
  }
  const templateButtonResponse = readRecord(message, "templateButtonReplyMessage");
  if (templateButtonResponse) {
    return {
      type: MessageType.TEXT,
      text:
        readString(templateButtonResponse, "selectedDisplayText") ??
        readString(templateButtonResponse, "selectedId"),
    };
  }
  const interactiveResponse = readRecord(message, "interactiveResponseMessage");
  if (interactiveResponse) {
    return {
      type: MessageType.TEXT,
      text: interactiveResponseText(interactiveResponse),
    };
  }
  const template = readRecord(message, "templateMessage");
  if (template) {
    return templateMessageContent(template);
  }
  const hydratedHsm = readNestedRecord(message, ["highlyStructuredMessage", "hydratedHsm"]);
  if (hydratedHsm) return templateMessageContent(hydratedHsm);
  const buttons = readRecord(message, "buttonsMessage");
  if (buttons) {
    return {
      type: MessageType.TEXT,
      text: interactiveButtonsText(buttons),
      interactive: legacyQuickReplyData(buttons),
    };
  }
  const interactive = readRecord(message, "interactiveMessage");
  if (interactive) {
    const listData = nativeInteractiveListData(interactive);
    return {
      type: MessageType.TEXT,
      text: nativeInteractiveText(interactive, listData?.kind !== "list"),
      interactive: listData ?? nativeQuickReplyData(interactive),
    };
  }
  const image = readRecord(message, "imageMessage");
  if (image) {
    return {
      type: MessageType.IMAGE,
      caption: readString(image, "caption"),
      media: extractMediaEnvelope(image),
    };
  }
  const sticker = readRecord(message, "stickerMessage");
  if (sticker) {
    return {
      type: MessageType.IMAGE,
      caption: null,
      sticker: true,
      media: extractMediaEnvelope(sticker),
    };
  }
  const document = readRecord(message, "documentMessage");
  if (document) {
    return {
      type: MessageType.DOCUMENT,
      caption: readString(document, "caption"),
      media: extractMediaEnvelope(document),
    };
  }
  const audio = readRecord(message, "audioMessage");
  if (audio) {
    return {
      type: readBoolean(audio, "ptt") ? MessageType.VOICE : MessageType.AUDIO,
      media: extractMediaEnvelope(audio),
    };
  }
  const video = readRecord(message, "videoMessage");
  if (video) {
    return {
      type: MessageType.VIDEO,
      caption: readString(video, "caption"),
      media: extractMediaEnvelope(video),
    };
  }
  return { type: MessageType.TEXT };
}

export function evolutionStoredMessageId(record: Record<string, unknown>) {
  const data = readRecord(record, "data") ?? record;
  const key = readRecord(data, "key") ?? readNestedRecord(data, ["message", "key"]);
  return stringValue(key?.id) ?? stringValue(key?.ID) ?? readString(data, "id");
}

export function evolutionStoredText(record: Record<string, unknown>) {
  const data = readRecord(record, "data") ?? record;
  const message = readRecord(data, "message") ?? data;
  const content = extractMessageContent(message);
  if (content.type !== MessageType.TEXT) return null;
  return content.text ?? content.caption ?? null;
}

function interactiveResponseText(interactive: Record<string, unknown>) {
  const nativeFlow = readRecord(interactive, "nativeFlowResponseMessage");
  const params = readString(nativeFlow ?? undefined, "paramsJson");
  if (params) {
    try {
      const parsed: unknown = JSON.parse(params);
      if (parsed && typeof parsed === "object") {
        const record = parsed as Record<string, unknown>;
        const selected =
          stringValue(record.title) ??
          stringValue(record.display_text) ??
          stringValue(record.name) ??
          stringValue(record.id);
        if (selected) return selected;
      }
    } catch {
      // Keep the provider's visible fallback below when paramsJson is malformed.
    }
  }
  return (
    readNestedString(interactive, ["body", "text"]) ?? readString(nativeFlow ?? undefined, "name")
  );
}

function extractLinkPreview(extended: Record<string, unknown> | null, text: string) {
  if (!extended) return null;
  const candidate =
    readString(extended, "matchedText") ??
    text.match(/https?:\/\/[^\s<>]+/i)?.[0] ??
    readString(extended, "canonicalUrl") ??
    null;
  const url = safeHttpUrl(candidate);
  if (!url) return null;
  const title = cleanPreviewText(readString(extended, "title"), 300);
  const description = cleanPreviewText(readString(extended, "description"), 1_000);
  const thumbnailDataUrl = imageThumbnailDataUrl(extended.jpegThumbnail);
  if (!title && !description && !thumbnailDataUrl) return null;
  return { url, title, description, thumbnailDataUrl };
}

function safeHttpUrl(value: string | null) {
  if (!value || value.length > 2_048) return null;
  try {
    const url = new URL(value);
    return (url.protocol === "http:" || url.protocol === "https:") && !url.username && !url.password
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

function cleanPreviewText(value: string | null, maxLength: number) {
  return value ? value.slice(0, maxLength) : null;
}

function imageThumbnailDataUrl(value: unknown) {
  const maxBytes = 512 * 1024;
  let buffer: Buffer | null = null;
  if (typeof value === "string") {
    const encoded = value.replace(/^data:image\/(?:jpeg|png|webp);base64,/i, "");
    if (!/^[a-z\d+/=\s]+$/i.test(encoded)) return null;
    buffer = Buffer.from(encoded, "base64");
  } else {
    const record = readRecord({ value }, "value");
    const data = Array.isArray(record?.data) ? record.data : Array.isArray(value) ? value : null;
    if (!data || data.length === 0 || data.length > maxBytes) return null;
    if (!data.every((item) => Number.isInteger(item) && Number(item) >= 0 && Number(item) <= 255)) {
      return null;
    }
    buffer = Buffer.from(data as number[]);
  }
  if (buffer.byteLength === 0 || buffer.byteLength > maxBytes) return null;
  const mimeType = thumbnailMimeType(buffer);
  return mimeType ? `data:${mimeType};base64,${buffer.toString("base64")}` : null;
}

function thumbnailMimeType(buffer: Buffer) {
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg";
  if (buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    return "image/png";
  }
  if (
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

function contactDisplayName(vcard: string) {
  const name = vcard.match(/^FN(?:;[^:]*)?:(.*)$/im)?.[1];
  return name ? unescapeVCardValue(name) : null;
}

function unescapeVCardValue(value: string) {
  return value
    .replace(/\\n/gi, " ")
    .replace(/\\([\\,;:])/g, "$1")
    .trim();
}

/**
 * WhatsApp list messages have no `conversation` field. Persisting a readable
 * representation keeps messages sent by third-party bots visible in Trixus.
 */
function interactiveListData(
  list: Record<string, unknown>,
): NonNullable<InboundMessageEvent["interactive"]> {
  const sections = recordArray(list.sections).map((section) => ({
    title: readString(section, "title"),
    options: recordArray(section.rows).map((row) => ({
      title: readString(row, "title") ?? "Opção",
      description: readString(row, "description"),
      rowId: readString(row, "rowId") ?? readString(row, "id"),
    })),
  }));
  return {
    kind: "list",
    buttonText: readString(list, "buttonText") ?? "Clique para ver",
    sections: sections.filter((section) => section.options.length > 0),
  };
}

function quickReplyData(
  labels: Array<string | null | undefined>,
): InboundMessageEvent["interactive"] {
  const options = [
    ...new Set(
      labels
        .map((label) => label?.trim())
        .filter(
          (label): label is string =>
            !!label &&
            label.length <= 200 &&
            !Array.from(label).some(
              (character) => character.charCodeAt(0) <= 31 || character.charCodeAt(0) === 127,
            ),
        ),
    ),
  ]
    .slice(0, 10)
    .map((text) => ({ text }));
  return options.length ? { kind: "quick-reply", options } : null;
}

function quickReplyLabel(value: unknown, depth = 0): string | null {
  if (depth >= 5) return null;
  if (typeof value === "string") return value.trim() || null;
  const record = readRecord({ value }, "value");
  if (!record) return null;
  for (const key of ["hydratedContentText", "conversation", "text"]) {
    const text = readString(record, key);
    if (text?.trim()) return text.trim();
  }
  return quickReplyLabel(
    readRecord(record, "hydratedHsm") ??
      readRecord(record, "hydratedTemplate") ??
      readRecord(record, "hydratedFourRowTemplate") ??
      readRecord(record, "displayText"),
    depth + 1,
  );
}

function templateQuickReplyData(
  template: Record<string, unknown>,
  depth = 0,
): InboundMessageEvent["interactive"] {
  if (depth >= 6) return null;
  const hydrated =
    readRecord(template, "hydratedTemplate") ?? readRecord(template, "hydratedFourRowTemplate");
  if (hydrated) {
    const options: Array<{ text: string; url?: string }> = [];
    for (const button of recordArray(hydrated.hydratedButtons).slice(0, 10)) {
      const reply = readRecord(button, "quickReplyButton");
      const link = readRecord(button, "urlButton");
      const validated = quickReplyData([quickReplyLabel(reply?.displayText ?? link?.displayText)]);
      if (!validated || validated.kind !== "quick-reply") continue;
      if (link) {
        const url = safeInteractiveUrl(readString(link, "url"));
        if (url) options.push({ text: validated.options[0].text, url });
      } else if (reply) options.push(validated.options[0]);
    }
    return options.length ? { kind: "quick-reply", options } : null;
  }

  const nativeTemplate = readRecord(template, "interactiveMessageTemplate");
  if (nativeTemplate) return nativeQuickReplyData(nativeTemplate);

  const legacy = readRecord(template, "fourRowTemplate");
  if (!legacy) return null;
  return quickReplyData(
    recordArray(legacy.buttons).map((button) => {
      const reply = readRecord(button, "quickReplyButton");
      return quickReplyLabel(reply?.displayText, depth + 1);
    }),
  );
}

function legacyQuickReplyData(
  buttons: Record<string, unknown>,
): InboundMessageEvent["interactive"] {
  return quickReplyData(
    recordArray(buttons.buttons).map((button) => {
      if (Number(button.type) !== 1 && button.type !== "quick_reply") return null;
      const reply = readRecord(button, "buttonText");
      return quickReplyLabel(reply?.displayText);
    }),
  );
}

function safeInteractiveUrl(value: string | null): string | null {
  if (
    !value ||
    value.length > 4096 ||
    [...value].some((character) => character.charCodeAt(0) <= 32 || character.charCodeAt(0) === 127)
  )
    return null;
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password
      ? value
      : null;
  } catch {
    return null;
  }
}

function nativeQuickReplyData(
  interactive: Record<string, unknown>,
): InboundMessageEvent["interactive"] {
  const nativeFlow = readRecord(interactive, "nativeFlowMessage");
  if (!nativeFlow) return null;
  const options: Array<{ text: string; url?: string }> = [];
  for (const button of recordArray(nativeFlow.buttons).slice(0, 10)) {
    const name = readString(button, "name");
    if (name !== "quick_reply" && name !== "cta_url") continue;
    const params = readString(button, "buttonParamsJson");
    if (!params || params.length > 16_384) continue;
    try {
      const parsed = readRecord({ value: JSON.parse(params) }, "value") ?? {};
      const text = readString(parsed, "display_text") ?? readString(parsed, "title");
      const validated = quickReplyData([text]);
      if (!validated || validated.kind !== "quick-reply") continue;
      if (name === "cta_url") {
        const url = safeInteractiveUrl(readString(parsed, "url"));
        if (url) options.push({ text: validated.options[0].text, url });
      } else options.push(validated.options[0]);
    } catch {
      /* Invalid provider button data must not suppress the message. */
    }
  }
  return options.length ? { kind: "quick-reply", options } : null;
}

function templateMessageContent(
  template: Record<string, unknown>,
): ReturnType<typeof extractMessageContent> {
  const body =
    readRecord(template, "hydratedTemplate") ??
    readRecord(template, "hydratedFourRowTemplate") ??
    readRecord(template, "fourRowTemplate");
  const text = templateMessageText(template);
  const interactive = templateQuickReplyData(template);
  const image = body && readRecord(body, "imageMessage");
  if (image)
    return {
      type: MessageType.IMAGE,
      caption: text,
      interactive,
      media: extractMediaEnvelope(image),
    };
  const video = body && readRecord(body, "videoMessage");
  if (video)
    return {
      type: MessageType.VIDEO,
      caption: text,
      interactive,
      media: extractMediaEnvelope(video),
    };
  const document = body && readRecord(body, "documentMessage");
  if (document)
    return {
      type: MessageType.DOCUMENT,
      caption: text,
      interactive,
      media: extractMediaEnvelope(document),
    };
  return { type: MessageType.TEXT, text, interactive };
}

function templateMessageText(template: Record<string, unknown>, depth = 0): string | null {
  if (depth >= 6) return null;
  const hydrated =
    readRecord(template, "hydratedTemplate") ?? readRecord(template, "hydratedFourRowTemplate");
  if (!hydrated) {
    const interactive = readRecord(template, "interactiveMessageTemplate");
    if (interactive) return nativeInteractiveText(interactive);
    const legacy = readRecord(template, "fourRowTemplate");
    if (!legacy) return null;
    const visibleHsm = (value: Record<string, unknown> | null) => {
      const resolved = readRecord(value ?? {}, "hydratedHsm");
      return resolved ? templateMessageText(resolved, depth + 1) : null;
    };
    const options = recordArray(legacy.buttons)
      .map((button) =>
        visibleHsm(
          readNestedRecord(button, ["quickReplyButton", "displayText"]) ??
            readNestedRecord(button, ["urlButton", "displayText"]) ??
            readNestedRecord(button, ["callButton", "displayText"]),
        ),
      )
      .filter((option): option is string => Boolean(option))
      .map((option) => `• ${option}`);
    return joinMessageParts([
      visibleHsm(readRecord(legacy, "highlyStructuredMessage")),
      visibleHsm(readRecord(legacy, "content")),
      visibleHsm(readRecord(legacy, "footer")),
      options.length ? `Opções:\n${options.join("\n")}` : null,
    ]);
  }
  const options = recordArray(hydrated.hydratedButtons)
    .map(
      (button) =>
        readNestedString(button, ["quickReplyButton", "displayText"]) ??
        readNestedString(button, ["urlButton", "displayText"]) ??
        readNestedString(button, ["callButton", "displayText"]),
    )
    .filter((option): option is string => Boolean(option))
    .map((option) => `• ${option}`);
  return joinMessageParts([
    readString(hydrated, "hydratedTitleText"),
    readString(hydrated, "hydratedContentText"),
    readString(hydrated, "hydratedFooterText"),
    options.length ? `Opções:\n${options.join("\n")}` : null,
  ]);
}

function interactiveButtonsText(buttons: Record<string, unknown>) {
  const options = recordArray(buttons.buttons)
    .map(
      (button) =>
        readNestedString(button, ["buttonText", "displayText"]) ??
        readString(button, "displayText"),
    )
    .filter((option): option is string => Boolean(option))
    .map((option) => `• ${option}`);
  return joinMessageParts([
    readString(buttons, "title") ?? readString(buttons, "headerText"),
    readString(buttons, "contentText") ?? readString(buttons, "text"),
    readString(buttons, "footerText"),
    options.length ? `Opções:\n${options.join("\n")}` : null,
  ]);
}

function nativeInteractiveText(interactive: Record<string, unknown>, includeOptions = true) {
  const nativeFlow = readRecord(interactive, "nativeFlowMessage");
  const options = includeOptions
    ? recordArray(nativeFlow?.buttons)
        .flatMap(nativeFlowButtonLabels)
        .map((option) => `• ${option}`)
    : [];
  return joinMessageParts([
    readNestedString(interactive, ["header", "title"]),
    readNestedString(interactive, ["body", "text"]),
    readNestedString(interactive, ["footer", "text"]),
    options.length ? `Opções:\n${options.join("\n")}` : null,
  ]);
}

function nativeInteractiveListData(
  interactive: Record<string, unknown>,
): Extract<NonNullable<InboundMessageEvent["interactive"]>, { kind: "list" }> | null {
  const nativeFlow = readRecord(interactive, "nativeFlowMessage");
  const listButton = recordArray(nativeFlow?.buttons).find((button) =>
    ["single_select", "open_list"].includes(readString(button, "name") ?? ""),
  );
  const paramsJson = readString(listButton ?? {}, "buttonParamsJson");
  if (!paramsJson) return null;

  try {
    const parsed: unknown = JSON.parse(paramsJson);
    const params = readRecord({ value: parsed }, "value");
    if (!params) return null;
    const sections = recordArray(params.sections)
      .map((section) => ({
        title: readString(section, "title"),
        options: recordArray(section.rows)
          .map((row) => ({
            title: readString(row, "title"),
            description: readString(row, "description"),
          }))
          .filter((option): option is { title: string; description: string | null } =>
            Boolean(option.title),
          )
          .map((option) => ({
            title: option.title!,
            description: option.description ?? undefined,
          })),
      }))
      .filter((section) => section.options.length > 0);
    if (!sections.length) return null;
    return {
      kind: "list",
      buttonText: readString(params, "buttonText") ?? "Clique para ver",
      sections,
    };
  } catch {
    return null;
  }
}

function nativeFlowButtonLabels(button: Record<string, unknown>) {
  const params = readString(button, "buttonParamsJson");
  if (!params) return readString(button, "name") ? [readString(button, "name")!] : [];
  try {
    const parsed: unknown = JSON.parse(params);
    if (!parsed || typeof parsed !== "object") return [];
    const record = parsed as Record<string, unknown>;
    const direct = stringValue(record.display_text) ?? stringValue(record.title);
    if (direct) return [direct];
    return rowsFromSections(record.sections)
      .map((row) => stringValue(row.title))
      .filter((row): row is string => Boolean(row));
  } catch {
    return [];
  }
}

function rowsFromSections(value: unknown) {
  return recordArray(value).flatMap((section) => recordArray(section.rows));
}

function joinMessageParts(parts: Array<string | null | undefined>) {
  const unique = parts
    .filter((part): part is string => Boolean(part?.trim()))
    .filter((part, index, items) => items.indexOf(part) === index);
  return unique.length ? unique.join("\n\n") : null;
}

function recordArray(value: unknown) {
  return Array.isArray(value)
    ? value.filter(
        (item): item is Record<string, unknown> => Boolean(item) && typeof item === "object",
      )
    : [];
}

function extractMediaEnvelope(media: Record<string, unknown>): InboundMessageEvent["media"] {
  return {
    url:
      readString(media, "mediaUrl") ??
      readString(media, "url") ??
      readString(media, "downloadUrl") ??
      readString(media, "directPath"),
    mimetype: readString(media, "mimetype") ?? readString(media, "mimeType"),
    fileName: readString(media, "fileName") ?? readString(media, "title"),
    sizeBytes: numberValue(media.fileLength ?? media.size ?? media.fileSize),
    durationMs: secondsToMs(numberValue(media.seconds ?? media.duration)),
    sha256: readString(media, "fileSha256") ?? readString(media, "mediaKeyTimestamp"),
  };
}

function extractProfilePictureUrl(value: Record<string, unknown> | null | undefined) {
  if (!value) return null;
  return (
    readString(value, "profilePictureUrl") ??
    readString(value, "profilePicUrl") ??
    readString(value, "profilePicURL") ??
    readString(value, "picture") ??
    readString(value, "avatar") ??
    readNestedString(value, ["contact", "profilePictureUrl"]) ??
    readNestedString(value, ["contact", "profilePicUrl"]) ??
    readNestedString(value, ["sender", "profilePictureUrl"]) ??
    readNestedString(value, ["sender", "profilePicUrl"])
  );
}

function extractQuoted(
  message: Record<string, unknown> | null,
  fallbackContext?: Record<string, unknown> | null,
) {
  const context = extractContextInfo(message, fallbackContext);
  if (!context) {
    return { providerMessageId: null, preview: null, type: null as MessageType | null };
  }
  const providerMessageId = readString(context, "stanzaId");
  const quotedMessage = readRecord(context, "quotedMessage");
  const quotedContent = extractMessageContent(quotedMessage);
  return {
    providerMessageId,
    preview: quotedContent.text ?? quotedContent.caption ?? mediaPreview(quotedContent.type),
    type: quotedContent.type,
  };
}

function extractContextInfo(
  message: Record<string, unknown> | null,
  fallbackContext?: Record<string, unknown> | null,
) {
  message = unwrapMessage(message);
  return (
    readNestedRecord(message, ["extendedTextMessage", "contextInfo"]) ??
    readNestedRecord(message, ["imageMessage", "contextInfo"]) ??
    readNestedRecord(message, ["audioMessage", "contextInfo"]) ??
    readNestedRecord(message, ["videoMessage", "contextInfo"]) ??
    readNestedRecord(message, ["documentMessage", "contextInfo"]) ??
    readNestedRecord(message, ["stickerMessage", "contextInfo"]) ??
    readNestedRecord(message, ["templateMessage", "contextInfo"]) ??
    fallbackContext ??
    null
  );
}

function isForwardedContext(context: Record<string, unknown> | null) {
  return context?.isForwarded === true || (numberValue(context?.forwardingScore) ?? 0) > 0;
}

function unwrapMessage(message: Record<string, unknown> | null): Record<string, unknown> | null {
  let current = message;
  const wrappers = [
    "ephemeralMessage",
    "viewOnceMessage",
    "viewOnceMessageV2",
    "viewOnceMessageV2Extension",
    "documentWithCaptionMessage",
    "editedMessage",
  ];
  for (let depth = 0; current && depth < 6; depth += 1) {
    const wrapper = firstRecord(current, wrappers);
    const nested = wrapper ? readRecord(wrapper, "message") : null;
    if (!nested) return current;
    current = nested;
  }
  return current;
}

function firstRecord(record: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const value = readRecord(record, key);
    if (value) return value;
  }
  return null;
}

function mediaPreview(type: MessageType | null) {
  if (type === MessageType.IMAGE) return "[imagem]";
  if (type === MessageType.AUDIO || type === MessageType.VOICE) return "[audio]";
  if (type === MessageType.VIDEO) return "[video]";
  if (type === MessageType.DOCUMENT) return "[documento]";
  return null;
}

function normalizeEvent(event?: string) {
  return event?.replace(/_/g, ".").toLowerCase();
}

function readRecord(value: Record<string, unknown>, key: string) {
  const item = value[key];
  return item && typeof item === "object" ? (item as Record<string, unknown>) : null;
}

function readString(value: Record<string, unknown> | undefined, key: string) {
  if (!value) return null;
  return stringValue(value[key]);
}

function readNestedString(value: Record<string, unknown> | undefined, path: string[]) {
  let current: unknown = value;
  for (const segment of path) {
    if (!current || typeof current !== "object") return null;
    current = (current as Record<string, unknown>)[segment];
  }
  return stringValue(current);
}

function readNestedRecord(value: Record<string, unknown> | null | undefined, path: string[]) {
  let current: unknown = value;
  for (const segment of path) {
    if (!current || typeof current !== "object") return null;
    current = (current as Record<string, unknown>)[segment];
  }
  return current && typeof current === "object" ? (current as Record<string, unknown>) : null;
}

function stringValue(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function numberValue(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function secondsToMs(value: number | null) {
  return value && value > 0 ? Math.round(value * 1000) : null;
}

function readBoolean(value: Record<string, unknown> | undefined, key: string) {
  return value?.[key] === true;
}

function phoneFromJid(value: string | null) {
  return phoneFromRemoteIdentity(value);
}

function ownerJid(data: Record<string, unknown> | undefined) {
  return (
    readString(data, "ownerJid") ??
    readNestedString(data, ["instance", "ownerJid"]) ??
    readNestedString(data, ["instance", "owner"]) ??
    readNestedString(data, ["me", "id"]) ??
    readString(data, "owner")
  );
}

function normalizeOwnerPhone(value: string | null) {
  return resolvePhoneIdentity([value])?.candidates[0] ?? null;
}

function resolvePhoneIdentity(values: Array<string | null | undefined>) {
  for (const value of values) {
    const identity = value?.trim();
    if (!identity || isGroupRemoteIdentity(identity) || isLidRemoteIdentity(identity)) continue;
    const phone = phoneFromRemoteIdentity(identity) ?? identity;
    if (!phone) continue;
    try {
      const candidates = normalizeRemotePhoneCandidates(phone);
      if (candidates.length) return { phone, candidates, source: identitySource(identity) };
    } catch {
      // Identidades técnicas ou incompletas não devem rejeitar todo o webhook.
    }
  }
  return null;
}

function isLidRemoteIdentity(value: string) {
  return value.toLowerCase().endsWith("@lid");
}

function identitySource(value: string) {
  if (value.includes("@")) return value.split("@")[1]?.toLowerCase() ?? "jid";
  return "phone";
}

function isGroupJid(value: string | null) {
  return isGroupRemoteIdentity(value);
}

function timestamp(payload: EvolutionWebhookPayload) {
  const dataTimestamp = Number(payload.data?.messageTimestamp);
  if (Number.isFinite(dataTimestamp) && dataTimestamp > 0) {
    return new Date(dataTimestamp < 10_000_000_000 ? dataTimestamp * 1000 : dataTimestamp);
  }
  const parsed = payload.date_time ? new Date(payload.date_time) : null;
  return parsed && Number.isFinite(parsed.getTime()) ? parsed : new Date();
}

function translateConnectionStatus(value: string | null) {
  const normalized = value?.toLowerCase();
  if (normalized === "open") return MessagingConnectionStatus.CONNECTED;
  if (normalized === "connecting") return MessagingConnectionStatus.CONNECTING;
  if (normalized === "close" || normalized === "closed")
    return MessagingConnectionStatus.DISCONNECTED;
  return MessagingConnectionStatus.ERROR;
}

function translateMessageStatus(value: string | null) {
  const normalized = value?.toLowerCase();
  if (!normalized) return null;
  if (["sent", "server_ack", "pending"].includes(normalized)) return MessageStatus.SENT;
  if (["delivered", "delivery_ack"].includes(normalized)) return MessageStatus.DELIVERED;
  if (["read", "read_ack"].includes(normalized)) return MessageStatus.READ;
  if (["error", "failed"].includes(normalized)) return MessageStatus.FAILED;
  return null;
}
