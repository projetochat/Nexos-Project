import { createHmac, timingSafeEqual } from "node:crypto";
import { BadRequestException, UnauthorizedException } from "@nestjs/common";
import { MessagingErrorCode, MessagingProviderError } from "../messaging.contracts";
type MetaGraphResponse = {
  error?: { code?: unknown };
  messages?: Array<{ id?: unknown }>;
  paging?: { next?: unknown; cursors?: { after?: unknown } };
  success?: unknown;
  url?: string;
  mime_type?: unknown;
};
type MetaPhone = { id?: unknown; display_phone_number?: unknown; verified_name?: unknown };
type MetaPhoneResponse = MetaGraphResponse & { data?: MetaPhone[] };
type MetaInspectionResponse = MetaGraphResponse & {
  data?: {
    is_valid?: unknown;
    app_id?: unknown;
    scopes?: unknown;
    expires_at?: unknown;
    data_access_expires_at?: unknown;
  };
};
export type AcceptedMetaMessage = MetaGraphResponse & {
  messages: [{ id: string }, ...Array<{ id?: unknown }>];
};
export type MetaCloudCredentials = {
  appId: string;
  appSecret: string;
  accessToken: string;
  phoneNumberId: string;
  wabaId: string;
  graphVersion: string;
  verifyToken: string;
};
export function verifyMetaSignature(
  body: Buffer,
  signature: string | undefined,
  appSecret: string,
) {
  if (!signature || !/^sha256=[a-f0-9]{64}$/i.test(signature))
    throw new UnauthorizedException("Assinatura do webhook inválida.");
  const actual = Buffer.from(signature.slice(7), "hex"),
    expected = createHmac("sha256", appSecret).update(body).digest();
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected))
    throw new UnauthorizedException("Assinatura do webhook inválida.");
}
export function validateMetaConfiguration(value: MetaCloudCredentials) {
  if (
    !value ||
    !["appId", "phoneNumberId", "wabaId"].every((k) =>
      /^\d{5,30}$/.test(value[k as keyof MetaCloudCredentials]),
    ) ||
    !/^v\d{2}\.0$/.test(value.graphVersion) ||
    !value.appSecret?.trim() ||
    !value.accessToken?.trim() ||
    !value.verifyToken?.trim()
  )
    throw new BadRequestException("Revise a configuração da API Oficial.");
  return value;
}
/** Fixed Graph host, bounded response and no automatic resend after an ambiguous POST. */
export class MetaCloudClient {
  constructor(
    private readonly credentials: MetaCloudCredentials,
    private readonly transport: typeof fetch = fetch,
  ) {
    validateMetaConfiguration(credentials);
  }
  async request<T extends MetaGraphResponse = MetaGraphResponse>(
    path: string,
    method: "GET" | "POST",
    body?: unknown,
    query: Record<string, string> = {},
  ) {
    if (
      path !== "debug_token" &&
      !/^\d{5,30}(?:\/(?:messages|message_templates|phone_numbers|subscribed_apps|media))?$/.test(
        path,
      )
    )
      throw new BadRequestException("Recurso Meta inválido.");
    const proof = createHmac("sha256", this.credentials.appSecret)
      .update(this.credentials.accessToken)
      .digest("hex");
    if (
      Object.entries(query).some(
        ([key, value]) =>
          !["fields", "limit", "after", "input_token"].includes(key) ||
          typeof value !== "string" ||
          value.length > 20000,
      )
    )
      throw new BadRequestException("Consulta Meta inválida.");
    const parameters = new URLSearchParams({ ...query, appsecret_proof: proof });
    let response: Response;
    try {
      response = await this.transport(
        `https://graph.facebook.com/${this.credentials.graphVersion}/${path}?${parameters}`,
        {
          method,
          headers: {
            Authorization: `Bearer ${this.credentials.accessToken}`,
            "Content-Type": "application/json",
          },
          ...(body ? { body: JSON.stringify(body) } : {}),
          redirect: "error",
          signal: AbortSignal.timeout(15000),
        },
      );
    } catch {
      throw new MessagingProviderError(
        MessagingErrorCode.PROVIDER_UNAVAILABLE,
        "Não foi possível concluir a comunicação com a Meta.",
        method === "GET",
        undefined,
        null,
        null,
        method,
        method === "POST",
      );
    }
    const reader = response.body?.getReader();
    let size = 0;
    const chunks: Uint8Array[] = [];
    if (reader) {
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > 1048576) {
            await reader.cancel();
            throw new Error("LIMIT");
          }
          chunks.push(value);
        }
      } catch {
        throw new MessagingProviderError(
          MessagingErrorCode.INVALID_PROVIDER_PAYLOAD,
          "Resposta da Meta inválida.",
          false,
          response.status,
          null,
          null,
          method,
          method === "POST",
        );
      }
    }
    let payload: unknown;
    try {
      payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      throw new MessagingProviderError(
        MessagingErrorCode.INVALID_PROVIDER_PAYLOAD,
        "Resposta da Meta inválida.",
        false,
        response.status,
        null,
        null,
        method,
        method === "POST",
      );
    }
    if (!payload || typeof payload !== "object" || Array.isArray(payload))
      throw new MessagingProviderError(
        MessagingErrorCode.INVALID_PROVIDER_PAYLOAD,
        "Resposta da Meta inválida.",
        false,
        response.status,
        null,
        null,
        method,
        method === "POST",
      );
    const result = payload as T;
    if (!response.ok || result.error)
      throw new MessagingProviderError(
        response.status === 401 || result.error?.code === 190
          ? MessagingErrorCode.AUTHENTICATION_FAILURE
          : MessagingErrorCode.PROVIDER_VALIDATION_ERROR,
        "A Meta não aceitou a operação. Confira a conexão, as permissões e as regras do WhatsApp.",
        (response.status === 429 || response.status >= 500) && method === "GET",
        response.status,
        typeof result.error?.code === "number" ? String(result.error.code) : null,
        null,
        method,
        method === "POST" && response.status >= 500,
      );
    return result;
  }
  private accepted(payload: MetaGraphResponse) {
    if (
      !Array.isArray(payload.messages) ||
      typeof payload.messages[0]?.id !== "string" ||
      !payload.messages[0].id ||
      payload.messages[0].id.length > 512
    )
      throw new MessagingProviderError(
        MessagingErrorCode.INVALID_PROVIDER_PAYLOAD,
        "A confirmação da Meta não foi recebida.",
        false,
        200,
        null,
        null,
        "POST",
        true,
      );
    return payload as AcceptedMetaMessage;
  }
  async sendText(to: string, text: string, quotedId?: string) {
    if (!/^\d{7,15}$/.test(to) || !text.trim() || text.length > 4096)
      throw new BadRequestException("Mensagem inválida.");
    return this.accepted(
      await this.request(`${this.credentials.phoneNumberId}/messages`, "POST", {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to,
        type: "text",
        text: { body: text },
        ...(quotedId ? { context: { message_id: quotedId } } : {}),
      }),
    );
  }
  async templates(after?: string) {
    return this.request(`${this.credentials.wabaId}/message_templates`, "GET", undefined, {
      fields: "id,name,status,language,components",
      limit: "100",
      ...(after ? { after } : {}),
    });
  }
  async sendTemplate(to: string, name: string, language: string, components: unknown[] = []) {
    if (
      !/^\d{7,15}$/.test(to) ||
      !/^\w{1,512}$/.test(name) ||
      !/^\w{2,12}$/.test(language) ||
      components.length > 20
    )
      throw new BadRequestException("Modelo inválido.");
    return this.accepted(
      await this.request(`${this.credentials.phoneNumberId}/messages`, "POST", {
        messaging_product: "whatsapp",
        to,
        type: "template",
        template: { name, language: { code: language }, components },
      }),
    );
  }
  async verifyAssets() {
    const inspector = new MetaCloudClient(
      {
        ...this.credentials,
        accessToken: `${this.credentials.appId}|${this.credentials.appSecret}`,
      },
      this.transport,
    );
    const inspection = await inspector.request<MetaInspectionResponse>(
      "debug_token",
      "GET",
      undefined,
      {
        input_token: this.credentials.accessToken,
      },
    );
    const data = inspection.data;
    const scopes = data?.scopes;
    if (
      !data?.is_valid ||
      String(data.app_id) !== this.credentials.appId ||
      !Array.isArray(scopes) ||
      !["whatsapp_business_messaging", "whatsapp_business_management"].every((scope) =>
        scopes.includes(scope),
      ) ||
      (Number(data.expires_at) > 0 && Number(data.expires_at) * 1000 <= Date.now()) ||
      (Number(data.data_access_expires_at) > 0 &&
        Number(data.data_access_expires_at) * 1000 <= Date.now())
    )
      throw new BadRequestException(
        "O token não pertence ao aplicativo, expirou ou não possui as permissões do WhatsApp.",
      );
    let after: string | undefined;
    let phone: MetaPhone | undefined;
    for (let page = 0; page < 10; page++) {
      const result = await this.request<MetaPhoneResponse>(
        `${this.credentials.wabaId}/phone_numbers`,
        "GET",
        undefined,
        {
          fields: "id,display_phone_number,verified_name",
          limit: "100",
          ...(after ? { after } : {}),
        },
      );
      if (!Array.isArray(result.data))
        throw new BadRequestException("A Meta não confirmou os números da WABA.");
      phone = result.data.find((item) => String(item.id) === this.credentials.phoneNumberId);
      if (phone) break;
      after =
        typeof result.paging?.cursors?.after === "string" && result.paging.next
          ? result.paging.cursors.after
          : undefined;
      if (!after) break;
    }
    const normalized =
      typeof phone?.display_phone_number === "string"
        ? phone.display_phone_number.replace(/[^0-9]/g, "")
        : "";
    if (!/^\d{7,15}$/.test(normalized))
      throw new BadRequestException(
        "O número informado não pertence à WABA ou não foi confirmado pela Meta.",
      );
    return {
      phone: normalized,
      name: typeof phone?.verified_name === "string" ? phone.verified_name.slice(0, 200) : null,
    };
  }
  async subscribe() {
    const result = await this.request(`${this.credentials.wabaId}/subscribed_apps`, "POST", {});
    if (result.success !== true)
      throw new BadRequestException("A Meta não confirmou a assinatura dos eventos.");
  }
  async react(to: string, messageId: string, emoji: string | null) {
    if (!/^\d{7,15}$/.test(to) || !messageId.startsWith("wamid."))
      throw new BadRequestException("Mensagem não pertence à API Oficial.");
    return this.accepted(
      await this.request(`${this.credentials.phoneNumberId}/messages`, "POST", {
        messaging_product: "whatsapp",
        to,
        type: "reaction",
        reaction: { message_id: messageId, emoji: emoji ?? "" },
      }),
    );
  }

  async downloadMedia(id: string, maximumBytes: number) {
    if (
      !/^\d{5,30}$/.test(id) ||
      !Number.isSafeInteger(maximumBytes) ||
      maximumBytes < 1 ||
      maximumBytes > 100 * 1024 * 1024
    )
      throw new BadRequestException("Mídia inválida.");
    const info = await this.request(id, "GET");
    let url: URL;
    try {
      url = new URL(info.url as string);
    } catch {
      throw new BadRequestException("A Meta não informou o arquivo.");
    }
    if (
      url.protocol !== "https:" ||
      url.hostname !== "lookaside.fbsbx.com" ||
      url.username ||
      url.password ||
      (url.port && url.port !== "443")
    )
      throw new BadRequestException("Endereço de mídia Meta inválido.");
    try {
      const response = await this.transport(url, {
        headers: { Authorization: `Bearer ${this.credentials.accessToken}` },
        redirect: "error",
        signal: AbortSignal.timeout(30000),
      });
      if (!response.ok || Number(response.headers.get("content-length")) > maximumBytes)
        throw Error();
      const reader = response.body?.getReader();
      if (!reader) throw Error();
      let size = 0;
      const chunks: Uint8Array[] = [];
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > maximumBytes) {
          await reader.cancel();
          throw Error();
        }
        chunks.push(value);
      }
      if (!size) throw Error();
      return {
        body: Buffer.concat(chunks),
        mimeType:
          typeof info.mime_type === "string"
            ? info.mime_type
            : response.headers.get("content-type"),
      };
    } catch {
      throw new MessagingProviderError(
        MessagingErrorCode.MEDIA_DOWNLOAD_FAILED,
        "Não foi possível obter a mídia da Meta.",
        true,
      );
    }
  }
  async uploadMedia(buffer: Buffer, mimeType: string, fileName: string) {
    const proof = createHmac("sha256", this.credentials.appSecret)
      .update(this.credentials.accessToken)
      .digest("hex");
    const form = new FormData();
    form.set("messaging_product", "whatsapp");
    form.set("type", mimeType);
    form.set("file", new Blob([new Uint8Array(buffer)], { type: mimeType }), fileName);
    try {
      const r = await this.transport(
        `https://graph.facebook.com/${this.credentials.graphVersion}/${this.credentials.phoneNumberId}/media?appsecret_proof=${proof}`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${this.credentials.accessToken}` },
          body: form,
          redirect: "error",
          signal: AbortSignal.timeout(30000),
        },
      );
      const reader = r.body?.getReader();
      if (!reader) throw Error();
      let bytes = 0;
      const chunks: Uint8Array[] = [];
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.length;
        if (bytes > 65536) {
          await reader.cancel();
          throw Error();
        }
        chunks.push(value);
      }
      const payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      if (!r.ok || typeof payload.id !== "string" || !/^\d{5,30}$/.test(payload.id)) throw Error();
      return payload.id as string;
    } catch {
      throw new MessagingProviderError(
        MessagingErrorCode.MEDIA_UPLOAD_FAILED,
        "Não foi possível preparar o arquivo na Meta.",
        true,
      );
    }
  }
  async sendMedia(
    to: string,
    kind: "image" | "audio" | "video" | "document",
    mediaId: string,
    caption?: string | null,
    fileName?: string | null,
    quotedId?: string | null,
  ) {
    if (
      !/^\d{7,15}$/.test(to) ||
      !/^\d{5,30}$/.test(mediaId) ||
      !["image", "audio", "video", "document"].includes(kind)
    )
      throw new BadRequestException("Arquivo Meta inválido.");
    return this.accepted(
      await this.request(`${this.credentials.phoneNumberId}/messages`, "POST", {
        messaging_product: "whatsapp",
        to,
        type: kind,
        [kind]: {
          id: mediaId,
          ...(kind !== "audio" && caption ? { caption } : {}),
          ...(kind === "document" && fileName ? { filename: fileName } : {}),
        },
        ...(quotedId ? { context: { message_id: quotedId } } : {}),
      }),
    );
  }
}
