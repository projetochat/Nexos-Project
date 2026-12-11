import { DynamicModule, Inject, Injectable, Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { AiRuntimeModule } from "../ai/ai-runtime.module";
import { AiRuntimeService } from "../ai/ai-runtime.service";
import { AiRuntimeWorker } from "../ai/ai-runtime.worker";
import { HistoryRetentionService } from "../conversations/history-retention.service";
import { HistoryRetentionWorker } from "../conversations/history-retention.worker";
import { DepartmentInactivityClosureService } from "../departments/department-inactivity-closure.service";
import { PrismaService } from "../prisma/prisma.service";
import { OutboxDispatcherService } from "../queue/outbox-dispatcher.service";
import { RealtimePublisher } from "../realtime/realtime.publisher";
import { ChatPortsModule } from "./chat-ports.module";

export const CHAT_INACTIVITY_ADMISSION = Symbol("CHAT_INACTIVITY_ADMISSION");
type Admission = () => boolean;
@Injectable()
class PreparedAiWorker extends AiRuntimeWorker {
  constructor(
    @Inject(AiRuntimeService) runtime: AiRuntimeService,
    @Inject(CHAT_INACTIVITY_ADMISSION) admission: Admission,
  ) {
    super(runtime, admission);
  }
}
@Injectable()
class PreparedHistoryWorker extends HistoryRetentionWorker {
  constructor(
    @Inject(HistoryRetentionService) service: HistoryRetentionService,
    @Inject(CHAT_INACTIVITY_ADMISSION) admission: Admission,
  ) {
    super(service, admission);
  }
}
@Injectable()
class PreparedClosure extends DepartmentInactivityClosureService {
  constructor(
    @Inject(PrismaService) prisma: PrismaService,
    @Inject(OutboxDispatcherService) outbox: OutboxDispatcherService,
    @Inject(RealtimePublisher) realtime: RealtimePublisher,
    @Inject(ConfigService) config: ConfigService,
    @Inject(CHAT_INACTIVITY_ADMISSION) private readonly admission: Admission,
  ) {
    super(prisma, outbox, realtime, config);
  }
  private admitted() {
    try {
      return this.admission() === true;
    } catch {
      return false;
    }
  }
  override onApplicationBootstrap() {
    if (process.env.TRIXUS_INACTIVITY_PROCESSOR_ENABLED === "true" && this.admitted())
      super.onApplicationBootstrap();
  }
  override async runOnce(now = new Date()) {
    if (!this.admitted()) return { departments: 0, scanned: 0, closed: 0 };
    return super.runOnce(now);
  }
}
@Module({})
export class ChatInactivityModule {
  constructor(@Inject(CHAT_INACTIVITY_ADMISSION) _admission: Admission) {}
  static register(admission: Admission = () => false): DynamicModule {
    return {
      module: ChatInactivityModule,
      imports: [AiRuntimeModule, ChatPortsModule],
      providers: [
        { provide: CHAT_INACTIVITY_ADMISSION, useValue: admission },
        { provide: AiRuntimeWorker, useClass: PreparedAiWorker },
        HistoryRetentionService,
        { provide: HistoryRetentionWorker, useClass: PreparedHistoryWorker },
        { provide: DepartmentInactivityClosureService, useClass: PreparedClosure },
      ],
    };
  }
}
