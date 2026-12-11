import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
  Optional,
} from "@nestjs/common";
import { HistoryRetentionService } from "./history-retention.service";
@Injectable()
export class HistoryRetentionWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(HistoryRetentionWorker.name);
  private timer: ReturnType<typeof setInterval> | undefined;
  private running: Promise<void> | undefined;
  private stopping = false;
  constructor(
    @Inject(HistoryRetentionService) private readonly service: HistoryRetentionService,
    @Optional() private readonly ownershipAdmission: () => boolean = () => true,
  ) {}
  private admitted() {
    try {
      return this.ownershipAdmission() === true;
    } catch {
      return false;
    }
  }
  onApplicationBootstrap() {
    if (this.stopping || this.timer || !this.admitted()) return;
    if (process.env.TRIXUS_INACTIVITY_PROCESSOR_ENABLED !== "true") return;
    this.timer = setInterval(() => this.tick(), 300000);
    this.timer.unref();
    this.tick();
  }
  private tick() {
    if (this.stopping || this.running || !this.admitted()) return;
    this.running = this.service
      .cleanConfigured(() => !this.stopping && this.admitted())
      .catch(() => {
        this.logger.error("Não foi possível concluir o ciclo de retenção do histórico.");
      })
      .finally(() => {
        this.running = undefined;
      });
  }
  async onModuleDestroy() {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    await this.running;
  }
}
