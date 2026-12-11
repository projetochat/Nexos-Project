import { OutboxEventStatus } from "../generated/prisma";
import { MESSAGING_MEDIA_CLEANUP_REQUESTED } from "./media-cleanup.contract";
const MAX_ATTEMPTS = 25,
  PROCESSING_LEASE_MS = 5 * 60_000;
import { MessagingMediaCleanupProcessor, cleanupError } from "./messaging-media-cleanup.processor";
import {
  Inject,
  Injectable,
  OnApplicationBootstrap,
  OnModuleDestroy,
  Optional,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { MessagingMediaStorageService } from "./media/messaging-media-storage.service";

export { MESSAGING_MEDIA_CLEANUP_REQUESTED } from "./media-cleanup.contract";

@Injectable()
export class MessagingMediaCleanupService
  extends MessagingMediaCleanupProcessor
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<void> | null = null;
  private stopping = false;

  constructor(
    @Inject(PrismaService) prisma: PrismaService,
    @Inject(MessagingMediaStorageService)
    storage: MessagingMediaStorageService,
    @Optional() private readonly ownershipAdmission: () => boolean = () => true,
  ) {
    super(prisma, storage);
  }

  private admitted() {
    try {
      return this.ownershipAdmission() === true;
    } catch {
      return false;
    }
  }

  onApplicationBootstrap() {
    if (this.stopping || this.timer || !this.admitted()) return;
    this.timer = setInterval(() => void this.tick(), this.intervalMs());
    this.timer.unref?.();
    void this.tick();
  }

  async onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.stopping = true;
    await this.running;
  }

  async processPending(limit = 25) {
    await this.prisma.outboxEvent.updateMany({
      where: {
        type: MESSAGING_MEDIA_CLEANUP_REQUESTED,
        status: OutboxEventStatus.PROCESSING,
        processingAt: { lt: new Date(Date.now() - PROCESSING_LEASE_MS) },
        attempts: { lt: MAX_ATTEMPTS },
      },
      data: {
        status: OutboxEventStatus.FAILED,
        processingAt: null,
        lastError: "Processamento interrompido; limpeza reagendada.",
      },
    });
    const events = await this.prisma.outboxEvent.findMany({
      where: {
        type: MESSAGING_MEDIA_CLEANUP_REQUESTED,
        OR: [
          { status: OutboxEventStatus.PENDING },
          { status: OutboxEventStatus.FAILED, attempts: { lt: MAX_ATTEMPTS } },
        ],
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: limit,
      select: { id: true },
    });
    let processed = 0;
    for (const event of events) if (await this.process(event.id)) processed += 1;
    return { scanned: events.length, processed };
  }

  private tick() {
    if (this.stopping || this.running || !this.admitted()) return this.running;
    this.running = this.runTick().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async runTick() {
    try {
      await this.processPending();
    } catch (error) {
      this.logger.warn({
        event: "messaging.media.cleanup.poll_failed",
        error: cleanupError(error),
      });
    }
  }

  private intervalMs() {
    const value = Number(process.env.TRIXUS_MESSAGE_MEDIA_CLEANUP_INTERVAL_MS ?? 30_000);
    return Number.isFinite(value) && value >= 1_000 ? value : 30_000;
  }
}
