import {
  Inject,
  Injectable,
  Optional,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from "@nestjs/common";
import { RealtimeIntentDispatcher } from "./realtime-intent.dispatcher";
@Injectable()
export class RealtimeIntentWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private task?: Promise<unknown>;
  private stopping = false;
  private readonly abort = new AbortController();
  constructor(
    @Inject(RealtimeIntentDispatcher) private readonly dispatcher: RealtimeIntentDispatcher,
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
    if (process.env.TRIXUS_REALTIME_INTENT_PROCESSOR_ENABLED !== "true") return;
    this.timer = setInterval(() => this.tick(), 1000);
    this.timer.unref();
    this.tick();
  }
  private tick() {
    if (this.task || this.stopping || this.abort.signal.aborted || !this.admitted()) return;
    this.task = this.dispatcher
      .processPending(25, this.abort.signal, () => !this.stopping && this.admitted())
      .catch(() => undefined)
      .finally(() => {
        this.task = undefined;
      });
  }
  async onModuleDestroy() {
    clearInterval(this.timer);
    this.stopping = true;
    // The admitted HTTP attempt already has a bounded timeout. Let its ACK settle
    // before disconnecting dependencies or releasing aggregate ownership.
    await this.task;
    this.abort.abort();
  }
}
