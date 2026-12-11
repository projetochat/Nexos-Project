import {
  Inject,
  Injectable,
  Optional,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaService } from "../prisma/prisma.service";
import { dispatchLoginMetrics, loginMetricSettings } from "./index";

@Injectable()
export class LoginMetricsDispatcher implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private running: Promise<void> | null = null;
  private stopping = false;
  private readonly logger = new Logger(LoginMetricsDispatcher.name);
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ConfigService) private readonly config: ConfigService,
    @Optional() private readonly ownershipAdmission: () => boolean = () => true,
  ) {}
  private admitted() {
    try {
      return this.ownershipAdmission() === true;
    } catch {
      return false;
    }
  }
  onModuleInit() {
    if (this.stopping || this.timer || !this.admitted()) return;
    if (!loginMetricSettings(this.config)) return;
    // Configuration is validated before scheduling; network failures do not affect login.
    this.timer = setInterval(() => void this.tick(), 60000);
    this.timer.unref?.();
    void this.tick();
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
      await dispatchLoginMetrics(this.prisma, this.config);
    } catch {
      this.logger.warn({ event: "login_metrics.export_unavailable" });
    }
  }
  async onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    this.stopping = true;
    await this.running;
  }
}
