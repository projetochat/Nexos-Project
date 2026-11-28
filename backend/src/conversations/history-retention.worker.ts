import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from "@nestjs/common";
import { HistoryRetentionService } from "./history-retention.service";
@Injectable()
export class HistoryRetentionWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(HistoryRetentionWorker.name);
  private timer: ReturnType<typeof setInterval> | undefined;
  private running: Promise<void> | undefined;
  constructor(@Inject(HistoryRetentionService) private readonly service: HistoryRetentionService) {}
  onApplicationBootstrap() {
    if (process.env.TRIXUS_INACTIVITY_PROCESSOR_ENABLED !== "true") return;
    this.timer = setInterval(() => this.tick(), 300000);
    this.timer.unref();
    this.tick();
  }
  private tick() {
    if (this.running) return;
    this.running = this.service
      .cleanConfigured()
      .catch(() => {
        this.logger.error("Não foi possível concluir o ciclo de retenção do histórico.");
      })
      .finally(() => {
        this.running = undefined;
      });
  }
  async onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    await this.running;
  }
}
