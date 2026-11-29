import { Inject, Injectable, Logger } from "@nestjs/common";
import { OutboxEventStatus, Prisma } from "../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
import { MessagingMediaStorageService } from "./media/messaging-media-storage.service";
import { MESSAGING_MEDIA_CLEANUP_REQUESTED } from "./media-cleanup.contract";
export { MESSAGING_MEDIA_CLEANUP_REQUESTED } from "./media-cleanup.contract";
const MAX_ATTEMPTS = 25;
@Injectable()
export class MessagingMediaCleanupProcessor {
  protected readonly logger = new Logger("MessagingMediaCleanupService");
  constructor(
    @Inject(PrismaService) protected readonly prisma: PrismaService,
    @Inject(MessagingMediaStorageService) private readonly storage: MessagingMediaStorageService,
  ) {}
  async process(eventId: string) {
    const processingAt = new Date();
    const claimed = await this.prisma.outboxEvent.updateMany({
      where: {
        id: eventId,
        type: MESSAGING_MEDIA_CLEANUP_REQUESTED,
        OR: [
          { status: OutboxEventStatus.PENDING },
          { status: OutboxEventStatus.FAILED, attempts: { lt: MAX_ATTEMPTS } },
        ],
      },
      data: {
        status: OutboxEventStatus.PROCESSING,
        processingAt,
        attempts: { increment: 1 },
      },
    });
    if (claimed.count !== 1) return false;
    const event = await this.prisma.outboxEvent.findUnique({
      where: { id: eventId, processingAt, status: OutboxEventStatus.PROCESSING },
    });
    if (!event) return false;

    const own = {
      id: event.id,
      tenantId: event.tenantId,
      type: MESSAGING_MEDIA_CLEANUP_REQUESTED,
      status: OutboxEventStatus.PROCESSING,
      processingAt: event.processingAt,
      attempts: event.attempts,
    };
    try {
      for (const objectKey of cleanupObjectKeys(event.payload)) {
        // Selective history cleanup must not remove an object still used by another message.
        if (
          event.payload &&
          typeof event.payload === "object" &&
          !Array.isArray(event.payload) &&
          event.payload.preserveSharedReferences === true &&
          (await this.prisma.message.count({ where: { mediaStorageKey: objectKey } }))
        )
          continue;
        await this.storage.deleteObject(objectKey);
      }
      const completed = await this.prisma.outboxEvent.updateMany({
        where: own,
        data: {
          status: OutboxEventStatus.PROCESSED,
          processedAt: new Date(),
          processingAt: null,
          lastError: null,
        },
      });
      return completed.count === 1;
    } catch (error) {
      await this.prisma.outboxEvent.updateMany({
        where: own,
        data: {
          status: OutboxEventStatus.FAILED,
          processingAt: null,
          lastError: cleanupError(error),
        },
      });
      this.logger.warn({
        event: "messaging.media.cleanup.failed",
        outboxEventId: event.id,
        error: cleanupError(error),
      });
      return false;
    }
  }
}
function cleanupObjectKeys(value: Prisma.JsonValue) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  const objectKeys = (value as { objectKeys?: unknown }).objectKeys;
  if (!Array.isArray(objectKeys)) return [];
  return objectKeys.filter((item): item is string => typeof item === "string" && item.length > 0);
}

export function cleanupError(error: unknown) {
  return error instanceof Error ? error.message.slice(0, 500) : "Falha ao excluir mídia.";
}
