import type { AcceptedMetaMessage } from "./meta-cloud.protocol";
import { Inject, Injectable } from "@nestjs/common";
import { Prisma, MessagingProviderType } from "../../generated/prisma";
import {
  MessagingCapability,
  MessagingErrorCode,
  MessagingProviderError,
  type MessagingProvider,
  type SendMessageCommand,
  type SendMessageResult,
} from "../messaging.contracts";
import { MetaRuntime } from "./meta-runtime.service";
import { VoiceAudioTranscoderService } from "../media/voice-audio-transcoder.service";
import type { PreparedMetaTemplate } from "./meta-template";
@Injectable()
export class MetaMessagingProvider implements MessagingProvider {
  readonly type = MessagingProviderType.META_CLOUD;
  readonly capabilities = [
    MessagingCapability.TEXT,
    MessagingCapability.IMAGE,
    MessagingCapability.AUDIO,
    MessagingCapability.VIDEO,
    MessagingCapability.DOCUMENT,
    MessagingCapability.REACTION,
    MessagingCapability.TEMPLATE,
  ] as const;
  constructor(
    @Inject(MetaRuntime) private readonly runtime: MetaRuntime,
    @Inject(VoiceAudioTranscoderService) private readonly voice: VoiceAudioTranscoderService,
  ) {}
  async send(command: SendMessageCommand): Promise<SendMessageResult> {
    const { client, binding } = await this.runtime.load(command.tenantId, command.connectionId);
    const to = command.recipient.normalizedPhone.replace(/[^0-9]/g, "");
    if (command.externalChatId?.endsWith("@g.us"))
      throw new MessagingProviderError(
        MessagingErrorCode.UNSUPPORTED_MESSAGE_TYPE,
        "A API Oficial atende somente conversas individuais.",
      );
    if (command.quotedProviderMessageId && !command.quotedProviderMessageId.startsWith("wamid."))
      throw new MessagingProviderError(
        MessagingErrorCode.QUOTED_MESSAGE_PROVIDER_KEY_INVALID,
        "A mensagem citada pertence à conexão anterior. Envie sem a citação.",
      );
    const rows = await this.runtime.db.$queryRaw<Array<{ request: PreparedMetaTemplate }>>(
      Prisma.sql`SELECT request FROM trixus_meta_cloud.template_requests WHERE tenant_id=${command.tenantId} AND connection_id=${command.connectionId} AND message_id=${command.messageId}`,
    );
    const template = rows[0]?.request;
    let response: AcceptedMetaMessage;
    if (template) {
      if (
        template.appKey !== binding.app_key ||
        template.phoneId !== binding.phone_id ||
        template.bindingRevision !== binding.revision
      )
        throw new MessagingProviderError(
          MessagingErrorCode.DELIVERY_REJECTED,
          "A configuração Meta mudou. Prepare o modelo novamente.",
        );
      response = await client.sendTemplate(
        to,
        template.name,
        template.language,
        template.components,
      );
    } else {
      const latest = await this.runtime.db.message.findFirst({
        where: {
          tenantId: command.tenantId,
          conversationId: command.conversationId,
          direction: "INBOUND",
        },
        orderBy: { createdAt: "desc" },
        select: { createdAt: true },
      });
      if (!latest || Date.now() - latest.createdAt.getTime() >= 24 * 60 * 60 * 1000)
        throw new MessagingProviderError(
          MessagingErrorCode.DELIVERY_REJECTED,
          "A janela de atendimento da Meta terminou. Utilize um modelo aprovado.",
        );
      if (command.content.type === "TEXT")
        response = await client.sendText(
          to,
          command.content.text,
          command.quotedProviderMessageId ?? undefined,
        );
      else {
        if (!command.content.mediaBuffer?.length)
          throw new MessagingProviderError(
            MessagingErrorCode.MEDIA_FILE_MISSING,
            "Arquivo não disponível.",
          );
        let buffer = command.content.mediaBuffer,
          mime = command.content.mimeType ?? "application/octet-stream",
          name = command.content.fileName ?? "arquivo";
        if (command.content.type === "VOICE") {
          const converted = await this.voice.transcode(buffer, name, mime);
          buffer = converted.buffer;
          mime = converted.mimeType;
          name = converted.fileName;
        }
        const kind = (
          {
            IMAGE: "image",
            AUDIO: "audio",
            VOICE: "audio",
            VIDEO: "video",
            DOCUMENT: "document",
          } as const
        )[command.content.type];
        const mediaId = await client.uploadMedia(buffer, mime, name);
        response = await client.sendMedia(
          to,
          kind,
          mediaId,
          command.content.caption ?? command.content.text,
          name,
          command.quotedProviderMessageId,
        );
      }
    }
    return {
      accepted: true,
      providerMessageId: response.messages[0].id,
      providerChatId: to,
      providerTimestamp: new Date(),
      providerStatus: "accepted_by_meta",
    };
  }
  async react(
    tenantId: string,
    connectionId: string,
    to: string,
    messageId: string,
    emoji: string | null,
  ) {
    const { client } = await this.runtime.load(tenantId, connectionId);
    return client.react(to.replace(/[^0-9]/g, ""), messageId, emoji);
  }
}
