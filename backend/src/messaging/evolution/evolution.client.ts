import { Injectable } from "@nestjs/common";
import { MessagingErrorCode, MessagingProviderError } from "../messaging.contracts";
import { assertEvolutionConfigured, evolutionConfigFromEnv } from "./evolution.config";
import { classifyEvolutionProviderError } from "./evolution-provider-error.classifier";
import {
  EvolutionConnectionStateResponse,
  EvolutionContact,
  EvolutionCreateInstanceResponse,
  EvolutionProfilePictureResponse,
  EvolutionInstance,
  EvolutionWebhook,
  EvolutionSendTextResponse,
} from "./evolution.types";
import type { EvolutionMediaKind, EvolutionQuotedKey } from "./evolution-outbound-payload.factory";

type RequestOptions = {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  body?: unknown;
  maxResponseBytes?: number;
};

@Injectable()
export class EvolutionClient {
  async health() {
    const config = evolutionConfigFromEnv();
    if (!assertEvolutionConfigured(config)) return { ok: false, configured: false };
    try {
      const instances = await this.fetchInstances();
      return { ok: true, configured: true, instanceCount: instances.length };
    } catch (error) {
      if (error instanceof MessagingProviderError) {
        return {
          ok: false,
          configured: true,
          code: error.code,
          message: error.message,
          retryable: error.retryable,
        };
      }
      return { ok: false, configured: true, code: MessagingErrorCode.PROVIDER_UNAVAILABLE };
    }
  }

  createInstance(input: { instanceName: string }) {
    return this.request<EvolutionCreateInstanceResponse>("/instance/create", {
      method: "POST",
      body: {
        instanceName: input.instanceName,
        qrcode: true,
        integration: "WHATSAPP-BAILEYS",
      },
    });
  }

  connect(instanceName: string) {
    return this.request<EvolutionCreateInstanceResponse>(`/instance/connect/${instanceName}`);
  }

  connectionState(instanceName: string) {
    return this.request<EvolutionConnectionStateResponse>(
      `/instance/connectionState/${instanceName}`,
    );
  }

  logout(instanceName: string) {
    return this.request<unknown>(`/instance/logout/${instanceName}`, { method: "DELETE" });
  }

  deleteInstance(instanceName: string) {
    return this.request<unknown>(`/instance/delete/${instanceName}`, { method: "DELETE" });
  }

  async fetchInstances(instanceName?: string) {
    const query = instanceName ? `?instanceName=${encodeURIComponent(instanceName)}` : "";
    const response = await this.request<EvolutionInstance[] | { value?: EvolutionInstance[] }>(
      `/instance/fetchInstances${query}`,
    );
    return Array.isArray(response) ? response : (response.value ?? []);
  }

  async findInstance(instanceName: string) {
    const instances = await this.fetchInstances(instanceName).catch((error) => {
      if (
        error instanceof MessagingProviderError &&
        error.code === MessagingErrorCode.PROVIDER_UNAVAILABLE &&
        !error.retryable &&
        (error.httpStatus === 404 || error.message.toLowerCase().includes("not found"))
      ) {
        return [];
      }
      throw error;
    });
    return (
      instances.find(
        (instance) => instance.name === instanceName || instance.instanceName === instanceName,
      ) ?? null
    );
  }

  findWebhook(instanceName: string) {
    return this.request<EvolutionWebhook>(`/webhook/find/${instanceName}`);
  }

  setWebhook(input: { instanceName: string; webhookUrl: string; webhookSecret?: string | null }) {
    return this.request<unknown>(`/webhook/set/${input.instanceName}`, {
      method: "POST",
      body: {
        webhook: {
          enabled: true,
          url: input.webhookUrl,
          byEvents: false,
          base64: false,
          headers: input.webhookSecret ? { jwt_key: input.webhookSecret } : undefined,
          events: [
            "MESSAGES_UPSERT",
            "MESSAGES_EDITED",
            "MESSAGES_UPDATE",
            "MESSAGES_DELETE",
            "SEND_MESSAGE_UPDATE",
            "QRCODE_UPDATED",
            "CONNECTION_UPDATE",
          ],
        },
      },
    });
  }

  sendListReply(input: {
    instanceName: string;
    payload: {
      number: string;
      text: string;
      selectedRowId?: string | null;
      quoted: { key: EvolutionQuotedKey };
    };
  }) {
    return this.request<EvolutionSendTextResponse>(`/message/sendListReply/${input.instanceName}`, {
      method: "POST",
      body: input.payload,
    });
  }

  sendText(input: {
    instanceName: string;
    payload: {
      number?: string;
      text?: string;
      quoted?: { key: EvolutionQuotedKey };
    };
  }) {
    return this.request<EvolutionSendTextResponse>(`/message/sendText/${input.instanceName}`, {
      method: "POST",
      body: input.payload,
    });
  }

  sendContact(input: {
    instanceName: string;
    payload: {
      number?: string;
      contact: Array<{
        fullName: string;
        wuid: string;
        phoneNumber: string;
      }>;
    };
  }) {
    return this.request<EvolutionSendTextResponse>(`/message/sendContact/${input.instanceName}`, {
      method: "POST",
      body: input.payload,
    });
  }

  sendMedia(input: {
    instanceName: string;
    payload: {
      number?: string;
      mediatype?: EvolutionMediaKind;
      mimetype?: string;
      fileName?: string;
      caption?: string;
      quoted?: { key: EvolutionQuotedKey };
    };
    media: Buffer;
    mimeType: string;
    fileName: string;
  }) {
    const form = new FormData();
    for (const [key, value] of Object.entries(input.payload)) {
      if (value === undefined) continue;
      form.set(key, typeof value === "object" ? JSON.stringify(value) : String(value));
    }
    form.set("file", new Blob([input.media], { type: input.mimeType }), input.fileName);
    return this.requestForm<EvolutionSendTextResponse>(
      `/message/sendMedia/${input.instanceName}`,
      form,
    );
  }

  sendAudio(input: {
    instanceName: string;
    payload: { number?: string; quoted?: { key: EvolutionQuotedKey } };
    media: Buffer;
    mimeType: string;
    fileName: string;
  }) {
    const form = new FormData();
    for (const [key, value] of Object.entries(input.payload)) {
      if (value === undefined) continue;
      form.set(key, typeof value === "object" ? JSON.stringify(value) : String(value));
    }
    form.set("file", new Blob([input.media], { type: input.mimeType }), input.fileName);
    return this.requestForm<EvolutionSendTextResponse>(
      `/message/sendWhatsAppAudio/${input.instanceName}`,
      form,
    );
  }

  sendReaction(input: {
    instanceName: string;
    payload: { key?: EvolutionQuotedKey; reaction?: string };
  }) {
    return this.request<EvolutionSendTextResponse>(`/message/sendReaction/${input.instanceName}`, {
      method: "POST",
      body: input.payload,
    });
  }

  updateBlockStatus(input: { instanceName: string; number: string; status: "block" | "unblock" }) {
    return this.request<unknown>(`/chat/updateBlockStatus/${input.instanceName}`, {
      method: "POST",
      body: { number: input.number, status: input.status },
    });
  }

  updateMessage(input: { instanceName: string; chat: string; messageId: string; message: string }) {
    const key = { remoteJid: input.chat, fromMe: true, id: input.messageId };
    return this.request<unknown>(`/chat/updateMessage/${input.instanceName}`, {
      method: "POST",
      body: { number: input.chat, key, text: input.message },
    }).catch(() =>
      this.request<unknown>(`/message/edit/${input.instanceName}`, {
        method: "POST",
        body: { chat: input.chat, messageId: input.messageId, message: input.message },
      }),
    );
  }

  async deleteMessage(input: { instanceName: string; remoteJid: string; messageId: string }) {
    const key = { remoteJid: input.remoteJid, fromMe: true, id: input.messageId };
    const response = await this.request<unknown>(
      `/chat/deleteMessageForEveryone/${input.instanceName}`,
      {
        method: "DELETE",
        body: key,
      },
    );
    if (!isConfirmedMessageDeletion(response, key)) {
      throw new MessagingProviderError(
        MessagingErrorCode.INVALID_PROVIDER_PAYLOAD,
        "Evolution did not confirm deletion for the requested message.",
        false,
        undefined,
        undefined,
        `/chat/deleteMessageForEveryone/${input.instanceName}`,
        "DELETE",
      );
    }
    return response;
  }

  async createGroup(input: { instanceName: string; subject: string; participants: string[] }) {
    const response = await this.request<unknown>(`/group/create/${input.instanceName}`, {
      method: "POST",
      body: {
        subject: input.subject,
        participants: input.participants,
      },
    });
    return { groupJid: extractGroupJid(response) };
  }

  updateGroupSubject(input: { instanceName: string; groupJid: string; subject: string }) {
    return this.request<unknown>(
      `/group/updateGroupSubject/${input.instanceName}?groupJid=${encodeURIComponent(input.groupJid)}`,
      {
        method: "POST",
        body: { subject: input.subject, groupJid: input.groupJid },
      },
    );
  }

  updateGroupDescription(input: { instanceName: string; groupJid: string; description: string }) {
    return this.request<unknown>(
      `/group/updateGroupDescription/${input.instanceName}?groupJid=${encodeURIComponent(input.groupJid)}`,
      {
        method: "POST",
        body: { description: input.description, groupJid: input.groupJid },
      },
    );
  }

  async updateGroupPicture(input: { instanceName: string; groupJid: string; image: string }) {
    const path = `/group/updateGroupPicture/${input.instanceName}?groupJid=${encodeURIComponent(input.groupJid)}`;
    const body = { groupJid: input.groupJid, image: rawBase64Image(input.image) };

    try {
      return await this.request<unknown>(path, { method: "PUT", body });
    } catch (error) {
      // Evolution v2 uses PUT, while older installations still expose this endpoint as POST.
      if (!isLegacyGroupPictureRoute(error)) throw error;
      return this.request<unknown>(path, { method: "POST", body });
    }
  }

  updateGroupParticipants(input: {
    instanceName: string;
    groupJid: string;
    action: "add" | "remove" | "promote" | "demote";
    participants: string[];
  }) {
    return this.request<unknown>(`/group/updateParticipant/${input.instanceName}`, {
      method: "POST",
      body: {
        groupJid: input.groupJid,
        action: input.action,
        participants: input.participants,
      },
    });
  }

  leaveGroup(input: { instanceName: string; groupJid: string }) {
    return this.request<unknown>(`/group/leaveGroup/${input.instanceName}`, {
      method: "DELETE",
      body: { groupJid: input.groupJid },
    });
  }

  async fetchGroups(input: { instanceName: string; getParticipants?: boolean }) {
    const getParticipants = input.getParticipants ?? true;
    const response = await this.request<unknown>(
      `/group/fetchAllGroups/${input.instanceName}?getParticipants=${getParticipants}`,
    );
    return extractGroups(response);
  }

  async findGroupInfo(input: { instanceName: string; groupJid: string }) {
    const response = await this.request<unknown>(
      `/group/findGroupInfos/${input.instanceName}?groupJid=${encodeURIComponent(input.groupJid)}`,
    );
    return extractGroupInfo(response);
  }

  async findContacts(input: { instanceName: string }) {
    const response = await this.request<unknown>(`/chat/findContacts/${input.instanceName}`, {
      method: "POST",
      body: { where: {} },
    });
    return extractContacts(response);
  }

  /**
   * Reads the message store kept by Evolution after the WhatsApp session has
   * synchronized. The API has changed its envelope between v2 releases, so
   * callers receive the raw records and the normalizer owns the conversion.
   */
  async findChats(input: { instanceName: string; page?: number; pageSize?: number }) {
    const response = await this.request<unknown>(`/chat/findChats/${input.instanceName}`, {
      method: "POST",
      body: {
        where: {},
        page: input.page ?? 1,
        offset: input.pageSize ?? 100,
      },
    });
    return extractStoredRecords(response, ["chats", "records"]);
  }

  async findMessages(input: {
    instanceName: string;
    remoteJid?: string;
    messageId?: string;
    page?: number;
    pageSize?: number;
  }) {
    if (!input.remoteJid?.trim() && !input.messageId?.trim())
      throw new Error("Message lookup requires an exact chat or message identifier.");
    const response = await this.request<unknown>(`/chat/findMessages/${input.instanceName}`, {
      method: "POST",
      // Exact media recovery must remain bounded even if the provider ignores its filters.
      maxResponseBytes: input.messageId ? 1024 * 1024 : undefined,
      body: {
        where: {
          key: {
            ...(input.remoteJid ? { remoteJid: input.remoteJid } : {}),
            ...(input.messageId ? { id: input.messageId } : {}),
          },
        },
        page: input.page ?? 1,
        offset: input.pageSize ?? 100,
        additionalFields: { limit: input.pageSize ?? 100 },
      },
    });
    return extractStoredRecords(response, ["messages", "records"]);
  }

  async fetchBusinessName(input: {
    instanceName: string;
    remoteJid: string;
  }): Promise<string | null> {
    if (!/^\d+@(s\.whatsapp\.net|lid)$/.test(input.remoteJid)) return null;
    const value = await this.request<unknown>(`/chat/fetchBusinessProfile/${input.instanceName}`, {
      method: "POST",
      body: { number: input.remoteJid },
      maxResponseBytes: 64 * 1024,
    });
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const record = value as Record<string, unknown>;
    if (record.isBusiness !== true || (record.wid && record.wid !== input.remoteJid)) return null;
    const name = typeof record.verifiedName === "string" ? record.verifiedName.trim() : "";
    return name &&
      name.length <= 256 &&
      ![...name].some(
        (character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
      )
      ? name
      : null;
  }

  async fetchProfilePictureUrl(input: {
    instanceName: string;
    number: string;
  }): Promise<string | null> {
    const response = await this.request<EvolutionProfilePictureResponse | unknown>(
      `/chat/fetchProfilePictureUrl/${input.instanceName}`,
      {
        method: "POST",
        body: { number: input.number },
      },
    );
    return extractProfilePictureUrl(response);
  }

  updateProfilePicture(input: {
    instanceName: string;
    media: Buffer;
    mimeType: string;
    fileName: string;
  }) {
    const form = new FormData();
    form.set("file", new Blob([input.media], { type: input.mimeType }), input.fileName);
    return this.requestForm<unknown>(`/chat/updateProfilePicture/${input.instanceName}`, form);
  }

  removeProfilePicture(instanceName: string) {
    return this.request<unknown>(`/chat/removeProfilePicture/${instanceName}`, {
      method: "DELETE",
    });
  }

  async getBase64FromMediaMessage(input: {
    instanceName: string;
    message: unknown;
    maxBytes?: number;
  }): Promise<{ body: Buffer; mimeType?: string | null; fileName?: string | null }> {
    const endpoint = `/chat/getBase64FromMediaMessage/${input.instanceName}`;
    const maxBytes =
      Number.isSafeInteger(input.maxBytes) && input.maxBytes! > 0
        ? input.maxBytes!
        : 32 * 1024 * 1024;
    const maxResponseBytes = Math.ceil((maxBytes * 4) / 3) + 64 * 1024;
    const payloads = [
      { message: input.message },
      { message: input.message, convertToMp4: false },
      input.message,
    ];
    let lastError: unknown;
    for (const payload of payloads) {
      try {
        const response = await this.request<unknown>(endpoint, {
          method: "POST",
          body: payload,
          maxResponseBytes,
        });
        const extracted = extractBase64Media(response, maxBytes);
        if (extracted) return extracted;
      } catch (error) {
        if (
          error instanceof MessagingProviderError &&
          error.code === MessagingErrorCode.MEDIA_DOWNLOAD_FAILED
        ) {
          throw error;
        }
        lastError = error;
      }
    }
    if (lastError instanceof Error) throw lastError;
    throw new MessagingProviderError(
      MessagingErrorCode.MEDIA_DOWNLOAD_FAILED,
      "Evolution did not return downloadable media.",
      true,
    );
  }

  private async request<T>(path: string, options: RequestOptions = {}): Promise<T> {
    return this.fetchJson(path, {
      method: options.method ?? "GET",
      headers: { "Content-Type": "application/json" },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      maxResponseBytes: options.maxResponseBytes,
    });
  }

  private async requestForm<T>(path: string, body: FormData): Promise<T> {
    return this.fetchJson(path, { method: "POST", body });
  }

  private async fetchJson<T>(
    path: string,
    options: {
      method: string;
      headers?: Record<string, string>;
      body?: RequestInit["body"];
      maxResponseBytes?: number;
    },
  ): Promise<T> {
    const config = evolutionConfigFromEnv();
    if (!assertEvolutionConfigured(config)) {
      throw new MessagingProviderError(
        MessagingErrorCode.PROVIDER_UNAVAILABLE,
        "Evolution API is not configured.",
      );
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), config.timeoutMs);
    try {
      const response = await fetch(`${config.baseUrl}${path}`, {
        method: options.method,
        headers: {
          apikey: config.apiKey,
          ...(options.headers ?? {}),
        },
        body: options.body,
        signal: controller.signal,
        redirect: "error",
      });

      const data = await readJson(response, options.maxResponseBytes);
      if (!response.ok || evolutionSemanticError(data)) {
        throw classifyEvolutionProviderError({
          status: response.ok ? 502 : response.status,
          statusText: response.ok ? "Evolution returned an error payload" : response.statusText,
          data,
          endpointPath: path,
          method: options.method,
        });
      }
      return data as T;
    } catch (error) {
      if (error instanceof MessagingProviderError) throw error;
      if ((error as { name?: string }).name === "AbortError") {
        throw classifyEvolutionProviderError({
          timeout: true,
          endpointPath: path,
          method: options.method,
        });
      }
      throw classifyEvolutionProviderError({
        code: (error as { code?: string }).code,
        cause: error,
        endpointPath: path,
        method: options.method,
      });
    } finally {
      clearTimeout(timeout);
    }
  }
}

function evolutionSemanticError(data: unknown) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return false;
  const payload = data as { error?: unknown; success?: unknown; status?: unknown };
  return (
    payload.error === true ||
    payload.success === false ||
    (typeof payload.status === "string" && payload.status.toLowerCase() === "error")
  );
}

function isConfirmedMessageDeletion(
  value: unknown,
  expected: { id: string; remoteJid: string; fromMe: boolean },
) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const response = value as Record<string, unknown>;
  const candidate =
    response.key && typeof response.key === "object" && !Array.isArray(response.key)
      ? (response.key as Record<string, unknown>)
      : response.response &&
          typeof response.response === "object" &&
          !Array.isArray(response.response) &&
          (response.response as Record<string, unknown>).key &&
          typeof (response.response as Record<string, unknown>).key === "object"
        ? ((response.response as Record<string, unknown>).key as Record<string, unknown>)
        : null;
  return (
    candidate?.id === expected.id &&
    candidate.remoteJid === expected.remoteJid &&
    candidate.fromMe === expected.fromMe
  );
}

async function readJson(response: Response, maxBytes?: number) {
  if (typeof response.text !== "function") {
    try {
      return (await response.json()) as unknown;
    } catch {
      return null;
    }
  }
  const text = maxBytes ? await readResponseTextLimited(response, maxBytes) : await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

async function readResponseTextLimited(response: Response, maxBytes: number) {
  const declaredLength = response.headers?.get?.("content-length");
  if (declaredLength && /^\d+$/.test(declaredLength) && Number(declaredLength) > maxBytes) {
    throw mediaResponseTooLarge();
  }
  if (!response.body || typeof response.body.getReader !== "function") {
    const text = await response.text();
    if (Buffer.byteLength(text, "utf8") > maxBytes) throw mediaResponseTooLarge();
    return text;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw mediaResponseTooLarge();
      }
      text += decoder.decode(chunk.value, { stream: true });
    }
    return text + decoder.decode();
  } finally {
    reader.releaseLock();
  }
}

function mediaResponseTooLarge() {
  return new MessagingProviderError(
    MessagingErrorCode.MEDIA_DOWNLOAD_FAILED,
    "Evolution media response exceeds the configured limit.",
    false,
  );
}

function rawBase64Image(value: string) {
  const dataUrl = /^data:image\/[a-z0-9.+-]+;base64,([a-z0-9+/=\r\n]+)$/i.exec(value);
  return (dataUrl?.[1] ?? value).replace(/\s+/g, "");
}

function isLegacyGroupPictureRoute(error: unknown) {
  return (
    error instanceof MessagingProviderError &&
    (error.httpStatus === 404 || error.httpStatus === 405)
  );
}

function extractGroupInfo(value: unknown): {
  subject?: string | null;
  name?: string | null;
  imageUrl?: string | null;
  createdAt?: Date | null;
  description?: string | null;
  descriptionPresent?: boolean;
  participants?: Array<{
    externalParticipantId: string;
    phone?: string | null;
    lid?: string | null;
    displayName?: string | null;
    isAdmin: boolean;
    isSuperAdmin: boolean;
  }>;
} | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const snapshot = extractGroupSnapshot(record);
  if (snapshot) return { ...snapshot, name: snapshot.subject };
  const subject =
    stringField(record, "subject") ??
    stringField(record, "name") ??
    stringField(record, "groupName") ??
    stringField(record, "title");
  if (subject) {
    return {
      subject,
      name: subject,
      imageUrl:
        stringField(record, "pictureUrl") ??
        stringField(record, "profilePictureUrl") ??
        stringField(record, "picture") ??
        stringField(record, "imageUrl"),
      createdAt: dateField(record, "creation") ?? dateField(record, "createdAt"),
      ...groupDescriptionFields(record),
      participants: groupParticipantsFromRecord(record),
    };
  }
  for (const nested of Object.values(record)) {
    const info = extractGroupInfo(nested);
    if (info) return info;
  }
  return null;
}

function extractGroupJid(value: unknown): string | null {
  if (typeof value === "string") return value.endsWith("@g.us") ? value : null;
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const jid =
    stringField(record, "id") ??
    stringField(record, "gid") ??
    stringField(record, "jid") ??
    stringField(record, "groupJid") ??
    stringField(record, "remoteJid");
  if (jid?.endsWith("@g.us")) return jid;
  for (const nested of Object.values(record)) {
    const nestedJid = extractGroupJid(nested);
    if (nestedJid) return nestedJid;
  }
  return null;
}

function extractGroups(value: unknown): Array<{
  groupJid: string;
  subject: string;
  imageUrl?: string | null;
  createdAt?: Date | null;
  description?: string | null;
  descriptionPresent?: boolean;
  participants: Array<{
    externalParticipantId: string;
    phone?: string | null;
    lid?: string | null;
    displayName?: string | null;
    isAdmin: boolean;
    isSuperAdmin: boolean;
  }>;
}> {
  const source = Array.isArray(value)
    ? value
    : value && typeof value === "object"
      ? ((value as Record<string, unknown>).groups ??
        (value as Record<string, unknown>).data ??
        (value as Record<string, unknown>).value)
      : null;
  if (!Array.isArray(source)) {
    throw new MessagingProviderError(
      MessagingErrorCode.INVALID_PROVIDER_PAYLOAD,
      "Evolution returned an invalid group list.",
      true,
    );
  }
  const groups = source.map((item) => extractGroupSnapshot(item));
  if (groups.some((item) => !item)) {
    throw new MessagingProviderError(
      MessagingErrorCode.INVALID_PROVIDER_PAYLOAD,
      "Evolution returned an incomplete group list.",
      true,
    );
  }
  return groups as Array<NonNullable<ReturnType<typeof extractGroupSnapshot>>>;
}

function extractContacts(value: unknown): EvolutionContact[] {
  const source = Array.isArray(value)
    ? value
    : value && typeof value === "object"
      ? ((value as Record<string, unknown>).contacts ??
        (value as Record<string, unknown>).data ??
        (value as Record<string, unknown>).value)
      : null;
  if (!Array.isArray(source)) return [];
  return source
    .map((item): EvolutionContact | null => {
      if (!item || typeof item !== "object") return null;
      const record = item as Record<string, unknown>;
      const id =
        stringField(record, "id") ??
        stringField(record, "remoteJid") ??
        stringField(record, "jid") ??
        phoneStringField(record, "number");
      const number =
        phoneStringField(record, "number") ??
        phoneStringField(record, "phone") ??
        phoneStringField(record, "waId") ??
        phoneStringField(record, "wuid") ??
        (id && looksLikeWhatsappPhoneIdentifier(id) ? phoneFromParticipant(id) : null);
      if (!id && !number) return null;
      return {
        id: id ?? undefined,
        remoteJid: stringField(record, "remoteJid") ?? id ?? undefined,
        pushName: stringField(record, "pushName"),
        name: stringField(record, "name"),
        verifiedName: stringField(record, "verifiedName"),
        notify: stringField(record, "notify"),
        contactName: stringField(record, "contactName"),
        shortName: stringField(record, "shortName"),
        displayName: stringField(record, "displayName"),
        profileName: stringField(record, "profileName"),
        number,
        profilePictureUrl:
          stringField(record, "profilePictureUrl") ??
          stringField(record, "profilePicUrl") ??
          stringField(record, "pictureUrl") ??
          stringField(record, "picture") ??
          stringField(record, "imageUrl"),
        isGroup: record.isGroup === true || stringField(record, "type") === "group",
        type: stringField(record, "type"),
      };
    })
    .filter((item): item is EvolutionContact => Boolean(item));
}

function extractStoredRecords(value: unknown, preferredPath: string[]) {
  const candidates: unknown[] = [];
  const record = value && typeof value === "object" ? (value as Record<string, unknown>) : null;
  if (Array.isArray(value)) candidates.push(value);
  if (record) {
    let preferred: unknown = record;
    for (const key of preferredPath) {
      if (!preferred || typeof preferred !== "object") break;
      preferred = (preferred as Record<string, unknown>)[key];
    }
    candidates.push(preferred);
    candidates.push(record.records, record.data, record.value, record.chats, record.messages);
    const response = record.response;
    if (response && typeof response === "object") {
      const nested = response as Record<string, unknown>;
      candidates.push(nested.records, nested.data, nested.value, nested.chats, nested.messages);
      for (const key of preferredPath) {
        const container = nested[key];
        if (container && typeof container === "object") {
          candidates.push((container as Record<string, unknown>).records, container);
        }
      }
    }
  }
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) return candidate.filter(isRecord);
    if (candidate && typeof candidate === "object") {
      const nested = candidate as Record<string, unknown>;
      if (Array.isArray(nested.records)) return nested.records.filter(isRecord);
      if (Array.isArray(nested.data)) return nested.data.filter(isRecord);
    }
  }
  return [] as Record<string, unknown>[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function looksLikeWhatsappPhoneIdentifier(value: string) {
  const lower = value.toLowerCase();
  if (lower.includes("@s.whatsapp.net") || lower.includes("@c.us")) return true;
  if (lower.includes("@")) return false;
  const digits = value.replace(/\D/g, "");
  return digits.length >= 10 && digits.length <= 15;
}

function extractGroupSnapshot(value: unknown) {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const groupJid = extractGroupJid(record);
  if (!groupJid) return null;
  const subject =
    stringField(record, "subject") ??
    stringField(record, "name") ??
    stringField(record, "groupName") ??
    "Grupo WhatsApp";
  return {
    groupJid,
    subject,
    imageUrl:
      stringField(record, "pictureUrl") ??
      stringField(record, "profilePictureUrl") ??
      stringField(record, "picture") ??
      stringField(record, "imageUrl"),
    createdAt: dateField(record, "creation") ?? dateField(record, "createdAt"),
    ...groupDescriptionFields(record),
    participants: groupParticipantsFromRecord(record),
  };
}

function groupParticipantsFromRecord(record: Record<string, unknown>) {
  const participants = extractGroupParticipants(
    record.participants ??
      record.participantsList ??
      record.participantList ??
      record.members ??
      record.users,
  );
  const creator = groupCreatorFromRecord(record);
  if (!creator) return participants;

  const creatorKeys = groupParticipantIdentityKeys(creator);
  const existingIndex = participants.findIndex((participant) =>
    groupParticipantIdentityKeys(participant).some((key) => creatorKeys.includes(key)),
  );
  if (existingIndex < 0) return [...participants, creator];

  return participants.map((participant, index) =>
    index === existingIndex ? { ...participant, isAdmin: true, isSuperAdmin: true } : participant,
  );
}

function groupCreatorFromRecord(record: Record<string, unknown>) {
  const owner = record.owner;
  if (!owner) return null;
  const ownerRecord =
    typeof owner === "string"
      ? { id: owner }
      : owner && typeof owner === "object" && !Array.isArray(owner)
        ? (owner as Record<string, unknown>)
        : null;
  if (!ownerRecord) return null;
  return (
    extractGroupParticipants([
      { ...ownerRecord, admin: "superadmin", isAdmin: true, isSuperAdmin: true },
    ])[0] ?? null
  );
}

function groupParticipantIdentityKeys(
  participant: NonNullable<ReturnType<typeof groupCreatorFromRecord>>,
) {
  const keys = new Set<string>();
  for (const value of [participant.externalParticipantId, participant.lid]) {
    const normalized = value?.trim().toLowerCase();
    if (normalized) keys.add(`id:${normalized}`);
  }
  const digits = participant.phone?.replace(/\D/g, "");
  if (digits) keys.add(`phone:${digits}`);
  return [...keys];
}

function extractGroupParticipants(value: unknown) {
  const source = Array.isArray(value)
    ? value
    : value && typeof value === "object"
      ? Object.values(value)
      : [];
  return source
    .map((participant) => {
      if (!participant || typeof participant !== "object") return null;
      const record = participant as Record<string, unknown>;
      const id =
        stringField(record, "id") ??
        stringField(record, "jid") ??
        stringField(record, "remoteJid") ??
        stringField(record, "participant") ??
        stringField(record, "phoneNumber") ??
        stringField(record, "phone") ??
        stringField(record, "number");
      if (!id) return null;
      const admin = stringField(record, "admin")?.trim().toLowerCase();
      const phone = phoneFromParticipant(
        stringField(record, "phoneNumber") ??
          stringField(record, "phone") ??
          stringField(record, "number") ??
          id,
      );
      const lid =
        stringField(record, "lid") ??
        stringField(record, "participantLid") ??
        lidFromParticipant(id);
      return {
        externalParticipantId: id,
        phone,
        lid,
        displayName:
          stringField(record, "name") ??
          stringField(record, "pushName") ??
          stringField(record, "notify") ??
          stringField(record, "verifiedName"),
        isAdmin: admin === "admin" || admin === "superadmin" || record.isAdmin === true,
        isSuperAdmin: admin === "superadmin" || record.isSuperAdmin === true,
      };
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item));
}

function dateField(record: Record<string, unknown>, key: string) {
  const value = record[key];
  if (value instanceof Date) return value;
  if (typeof value === "number") return new Date(value < 10000000000 ? value * 1000 : value);
  if (typeof value !== "string" || !value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function phoneFromParticipant(value: string) {
  if (value.toLowerCase().includes("@lid")) return null;
  const phone = value.split("@")[0]?.split(":")[0]?.replace(/\D/g, "");
  return phone || null;
}

function lidFromParticipant(value: string) {
  return value.toLowerCase().includes("@lid") ? value : null;
}

function groupDescriptionFields(record: Record<string, unknown>) {
  for (const key of ["description", "desc"] as const) {
    if (!Object.prototype.hasOwnProperty.call(record, key)) continue;
    const value = record[key];
    return {
      descriptionPresent: true,
      description: typeof value === "string" ? value : null,
    };
  }
  return { descriptionPresent: false as const };
}

function extractProfilePictureUrl(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const url =
    stringField(record, "profilePictureUrl") ??
    stringField(record, "picture") ??
    stringField(record, "url");
  if (url) return url;
  for (const nested of Object.values(record)) {
    const nestedUrl = extractProfilePictureUrl(nested);
    if (nestedUrl) return nestedUrl;
  }
  return null;
}

function extractBase64Media(
  value: unknown,
  maxBytes?: number,
): { body: Buffer; mimeType?: string | null; fileName?: string | null } | null {
  if (typeof value === "string") return decodeBase64Media(value, undefined, undefined, maxBytes);
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const mimeType =
    stringField(record, "mimetype") ??
    stringField(record, "mimeType") ??
    stringField(record, "contentType");
  const fileName = stringField(record, "fileName") ?? stringField(record, "filename");
  for (const key of ["base64", "media", "data"]) {
    const decoded = decodeBase64Media(record[key], mimeType, fileName, maxBytes);
    if (decoded) return decoded;
  }
  for (const nested of Object.values(record)) {
    const decoded = extractBase64Media(nested, maxBytes);
    if (decoded) {
      return {
        body: decoded.body,
        mimeType: decoded.mimeType ?? mimeType,
        fileName: decoded.fileName ?? fileName,
      };
    }
  }
  return null;
}

function decodeBase64Media(
  value: unknown,
  fallbackMimeType?: string | null,
  fallbackFileName?: string | null,
  maxBytes?: number,
) {
  if (typeof value !== "string" || value.length < 16) return null;
  const dataUri = /^data:([^;]+);base64,(.+)$/i.exec(value);
  const base64 = dataUri ? dataUri[2] : value;
  if (!/^[A-Za-z0-9+/=\r\n]+$/.test(base64)) return null;
  try {
    const normalized = base64.replace(/\s+/g, "");
    const padding = normalized.endsWith("==") ? 2 : normalized.endsWith("=") ? 1 : 0;
    const decodedLength = Math.floor((normalized.length * 3) / 4) - padding;
    if (maxBytes && decodedLength > maxBytes) throw mediaResponseTooLarge();
    const body = Buffer.from(normalized, "base64");
    if (maxBytes && body.length > maxBytes) throw mediaResponseTooLarge();
    if (body.length === 0) return null;
    return {
      body,
      mimeType: dataUri?.[1] ?? fallbackMimeType ?? null,
      fileName: fallbackFileName ?? null,
    };
  } catch (error) {
    if (error instanceof MessagingProviderError) throw error;
    return null;
  }
}

function stringField(record: Record<string, unknown>, key: string) {
  const value = record[key];
  return typeof value === "string" && value.trim() ? value : null;
}

function phoneStringField(record: Record<string, unknown>, key: string) {
  const value = record[key];
  if (typeof value === "string") return value.trim() ? value : null;
  if (typeof value === "number" && Number.isFinite(value)) return String(Math.trunc(value));
  return null;
}
