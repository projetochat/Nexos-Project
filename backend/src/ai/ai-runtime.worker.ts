import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from "@nestjs/common";
import { AiRuntimeService } from "./ai-runtime.service";
@Injectable()
export class AiRuntimeWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(AiRuntimeWorker.name);
  private timer?: NodeJS.Timeout;
  private running = false;
  constructor(@Inject(AiRuntimeService) private readonly runtime: AiRuntimeService) {}
  onApplicationBootstrap() {
    if (process.env.TRIXUS_INACTIVITY_PROCESSOR_ENABLED !== "true") return;
    this.timer = setInterval(() => void this.tick(), 5000);
    this.timer.unref();
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }
  private async tick() {
    if (this.running) return;
    this.running = true;
    try {
      await this.runtime.runOnce();
    } catch {
      this.logger.error("AI_RUNTIME_CYCLE_FAILED");
    } finally {
      this.running = false;
    }
  }
}
