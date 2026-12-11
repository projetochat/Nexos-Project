import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
  Optional,
} from "@nestjs/common";
import { AiRuntimeService } from "./ai-runtime.service";
@Injectable()
export class AiRuntimeWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(AiRuntimeWorker.name);
  private timer?: NodeJS.Timeout;
  private stopping = false;
  private task?: Promise<void>;
  private closing?: Promise<void>;
  constructor(
    @Inject(AiRuntimeService) private readonly runtime: AiRuntimeService,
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
    this.timer = setInterval(() => void this.tick(), 5000);
    this.timer.unref();
  }
  onModuleDestroy() {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    return (this.closing ??= this.task ?? Promise.resolve());
  }
  private tick() {
    if (this.task || this.stopping || !this.admitted()) return;
    this.task = Promise.resolve()
      .then(async () => {
        if (!this.stopping && this.admitted())
          await this.runtime.runOnce(new Date(), () => !this.stopping && this.admitted());
      })
      .catch(() => {
        this.logger.error("AI_RUNTIME_CYCLE_FAILED");
      })
      .finally(() => {
        this.task = undefined;
      });
    return this.task;
  }
}
