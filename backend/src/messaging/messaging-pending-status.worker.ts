import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from "@nestjs/common";
import { MessagingStatusService } from "./messaging-status.service";
@Injectable()
export class MessagingPendingStatusWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private task?: Promise<unknown>;
  private stopping = false;
  private readonly logger = new Logger(MessagingPendingStatusWorker.name);
  constructor(@Inject(MessagingStatusService) private readonly statuses: MessagingStatusService) {}
  onApplicationBootstrap() {
    if (process.env.TRIXUS_PENDING_STATUS_WORKER_ENABLED !== "true") return;
    this.timer = setInterval(() => this.tick(), 1000);
    this.timer.unref();
    this.tick();
  }
  private tick() {
    if (this.task || this.stopping) return;
    this.task = this.statuses
      .processPending()
      .catch(() => this.logger.warn({ event: "pending.status.retry.unresolved" }))
      .finally(() => {
        this.task = undefined;
      });
  }
  async onModuleDestroy() {
    this.stopping = true;
    clearInterval(this.timer);
    await this.task;
  }
}
