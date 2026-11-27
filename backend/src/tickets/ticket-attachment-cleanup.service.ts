import { Inject, Injectable, OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { FileStorageProvider } from "./storage/file-storage.provider";
import {
  TicketAttachmentCleanupProcessor,
  cleanupError,
} from "./ticket-attachment-cleanup.processor";
export { TICKET_ATTACHMENT_CLEANUP_REQUESTED } from "./ticket-attachment-cleanup.processor";

/** Legacy owner retains its existing polling and immediate processing behavior. */
@Injectable()
export class TicketAttachmentCleanupService
  extends TicketAttachmentCleanupProcessor
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<void> | null = null;
  private stopping = false;
  constructor(
    @Inject(PrismaService) prisma: PrismaService,
    @Inject(FileStorageProvider) storage: FileStorageProvider,
  ) {
    super(prisma, storage);
  }

  onApplicationBootstrap() {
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

  private tick() {
    if (this.stopping || this.running) return this.running;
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
        event: "ticket.attachments.cleanup.poll_failed",
        error: cleanupError(error),
      });
    }
  }

  private intervalMs() {
    const value = Number(process.env.TRIXUS_TICKET_ATTACHMENT_CLEANUP_INTERVAL_MS ?? 30_000);
    return Number.isFinite(value) && value >= 1_000 ? value : 30_000;
  }
}
