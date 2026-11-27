import { MessagingProviderError } from "./messaging.contracts";
import {
  ConflictException,
  UnsupportedMediaTypeException,
  PayloadTooLargeException,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import {
  MessageMediaState,
  MessageType,
  MessagingProviderType,
  type MessagingConnection,
} from "../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
import { EvolutionClient } from "./evolution/evolution.client";
import {
  MessagingMediaStorageService,
  maxSizeBytes,
  detectMimeType,
} from "./media/messaging-media-storage.service";
import { MessagingRetentionProducer } from "./messaging-retention.producer";
/** Preserve original identities and bytes; recovery via destination requires an exact provider key. No sends. */
export class ConnectionMigrationMedia {
  constructor(
    private readonly db: PrismaService,
    private readonly evolution: EvolutionClient,
    private readonly storage?: MessagingMediaStorageService,
  ) {}
  async preserve(source: MessagingConnection, messageIds: string[]) {
    const unavailableMediaIds: string[] = [];
    await new MessagingRetentionProducer(this.db, this.evolution).preserveMigrationMedia(
      source.tenantId,
      source.id,
    );
    for (let offset = 0; offset < messageIds.length; offset += 100) {
      const messages = await this.db.message.findMany({
        where: {
          tenantId: source.tenantId,
          id: { in: messageIds.slice(offset, offset + 100) },
          type: {
            in: [
              MessageType.IMAGE,
              MessageType.AUDIO,
              MessageType.VOICE,
              MessageType.VIDEO,
              MessageType.DOCUMENT,
            ],
          },
        },
        orderBy: { id: "asc" },
      });
      for (const message of messages) {
        const metadata = message.interactiveData;
        if (
          metadata &&
          typeof metadata === "object" &&
          !Array.isArray(metadata) &&
          metadata.deletedForEveryone === true
        )
          continue;
        if (message.mediaStorageKey && this.storage) {
          try {
            const bytes = await this.storage.readObject(message.mediaStorageKey);
            const hash = createHash("sha256").update(bytes).digest("hex");
            if (!message.mediaChecksum || hash === message.mediaChecksum) continue;
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
          }
        }
        if (
          !this.storage ||
          source.providerType !== MessagingProviderType.EVOLUTION ||
          !source.externalReference
        ) {
          throw new ConflictException(
            "A origem foi preservada: existem arquivos ainda não disponíveis no armazenamento do Trixus.",
          );
        }
        const id = message.externalMessageId ?? message.providerMessageId,
          chat = message.providerChatId;
        if (!id || !chat)
          throw new ConflictException(
            "A origem foi preservada: um arquivo não possui a identidade original necessária para recuperação.",
          );
        let instanceName = source.externalReference;
        let missingOriginal = false;
        let records: unknown[] = [];
        try {
          records = await this.evolution.findMessages({
            instanceName,
            remoteJid: chat,
            messageId: id,
            page: 1,
            pageSize: 10,
          });
          if (!records.length)
            records = await this.evolution.findMessages({
              instanceName,
              messageId: id,
              page: 1,
              pageSize: 10,
            });
        } catch (error) {
          if (!isMissingProviderInstance(error)) throw error;
          missingOriginal = true;
          missingOriginal = true;
          const destination = await this.db.messagingConnection.findFirst({
            where: { tenantId: source.tenantId, id: message.connectionId ?? "", archivedAt: null },
            select: { externalReference: true, providerType: true },
          });
          if (
            destination?.providerType === MessagingProviderType.EVOLUTION &&
            destination.externalReference &&
            destination.externalReference !== source.externalReference
          ) {
            instanceName = destination.externalReference;
            try {
              records = await this.evolution.findMessages({
                instanceName,
                remoteJid: chat,
                messageId: id,
                page: 1,
                pageSize: 10,
              });
            } catch (fallbackError) {
              if (!isMissingProviderInstance(fallbackError)) throw fallbackError;
            }
          }
        }
        const matches = records
          .map((row) => matchingRecord(row, id, chat, message.direction === "OUTBOUND"))
          .filter((row): row is Record<string, unknown> => row !== null);
        if (missingOriginal && matches.length !== 1) {
          unavailableMediaIds.push(message.id);
          continue;
        }
        if (matches.length !== 1)
          throw new ConflictException(
            "A origem foi preservada: um arquivo histórico ainda precisa ser recuperado do provedor original.",
          );
        let downloaded;
        try {
          downloaded = await this.evolution.getBase64FromMediaMessage({
            instanceName,
            message: matches[0],
            maxBytes: maxSizeBytes(message.type),
          });
        } catch (error) {
          if (!isMissingProviderInstance(error)) throw error;
          missingOriginal = true;
          const destination = await this.db.messagingConnection.findFirst({
            where: { tenantId: source.tenantId, id: message.connectionId ?? "", archivedAt: null },
            select: { externalReference: true, providerType: true },
          });
          if (
            destination?.providerType !== MessagingProviderType.EVOLUTION ||
            !destination.externalReference ||
            destination.externalReference === instanceName
          ) {
            unavailableMediaIds.push(message.id);
            continue;
          }
          try {
            const fallback = await this.evolution.findMessages({
              instanceName: destination.externalReference,
              remoteJid: chat,
              messageId: id,
              page: 1,
              pageSize: 10,
            });
            const exact = fallback
              .map((row) => matchingRecord(row, id, chat, message.direction === "OUTBOUND"))
              .filter((row): row is Record<string, unknown> => row !== null);
            if (exact.length !== 1) {
              unavailableMediaIds.push(message.id);
              continue;
            }
            downloaded = await this.evolution.getBase64FromMediaMessage({
              instanceName: destination.externalReference,
              message: exact[0],
              maxBytes: maxSizeBytes(message.type),
            });
          } catch (fallbackError) {
            if (!isMissingProviderInstance(fallbackError)) throw fallbackError;
            unavailableMediaIds.push(message.id);
            continue;
          }
        }
        if (
          message.mediaChecksum &&
          createHash("sha256").update(downloaded.body).digest("hex") !== message.mediaChecksum
        )
          throw new ConflictException(
            "O arquivo recuperado não corresponde ao original. Os registros foram preservados.",
          );
        const declaredMime =
          downloaded.mimeType ?? message.mediaMimeType ?? "application/octet-stream";
        const actualMime = detectMimeType(downloaded.body, declaredMime) ?? declaredMime;
        let stored;
        try {
          stored = await this.storage.storeDownloaded({
            tenantId: source.tenantId,
            conversationId: message.conversationId,
            body: downloaded.body,
            mimeType: actualMime,
            fileName: downloaded.fileName ?? message.mediaFileName,
            messageType: message.type,
          });
        } catch (error) {
          // The original provider is proven absent: invalid recovery bytes cannot be
          // made valid by retaining this local connection. Keep the failed record intact.
          if (
            missingOriginal &&
            (error instanceof UnsupportedMediaTypeException ||
              error instanceof PayloadTooLargeException)
          ) {
            unavailableMediaIds.push(message.id);
            continue;
          }
          throw error;
        }
        const verified = await this.storage.readObject(stored.objectKey);
        if (createHash("sha256").update(verified).digest("hex") !== stored.checksum)
          throw new ConflictException(
            "A integridade do arquivo recuperado não foi confirmada. A origem foi preservada.",
          );
        const updated = await this.db.message.updateMany({
          where: { tenantId: source.tenantId, id: message.id, updatedAt: message.updatedAt },
          data: {
            mediaStorageKey: stored.objectKey,
            mediaChecksum: stored.checksum,
            mediaMimeType: stored.mimeType,
            mediaFileName: stored.fileName,
            mediaSize: stored.sizeBytes,
            mediaState: MessageMediaState.READY,
          },
        });
        if (updated.count !== 1)
          throw new ConflictException(
            "O arquivo mudou durante a preservação. A origem foi mantida para nova conferência.",
          );
      }
    }
    return { unavailableMediaIds };
  }
}
function object(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
function matchingRecord(value: unknown, id: string, chat: string, fromMe: boolean) {
  const root = object(value),
    data = object(root?.data);
  const candidates = [root, data, object(root?.message), object(data?.message)].filter(
    (v): v is Record<string, unknown> => !!v,
  );
  const identities = candidates.filter((v) => Object.hasOwn(v, "key"));
  if (!identities.length) return null;
  const first = object(identities[0].key);
  for (const candidate of identities) {
    const key = object(candidate.key);
    if (
      !key ||
      key.id !== id ||
      key.fromMe !== fromMe ||
      typeof key.remoteJid !== "string" ||
      (key.remoteJid !== chat && key.remoteJidAlt !== chat) ||
      key.remoteJid !== first?.remoteJid ||
      key.remoteJidAlt !== first?.remoteJidAlt
    )
      return null;
  }
  return identities.find((v) => object(v.message)) ?? identities[0];
}

function isMissingProviderInstance(error: unknown) {
  return (
    error instanceof MessagingProviderError &&
    !error.retryable &&
    (error.httpStatus === 404 ||
      ((error.httpStatus == null || error.httpStatus === 400) &&
        /\binstance\b.*\b(?:does not exist|not found)\b/i.test(error.message)))
  );
}
