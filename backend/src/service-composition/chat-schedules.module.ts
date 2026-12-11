import { DynamicModule, Inject, Module, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ScheduleExecutorService } from "../schedules/schedule-executor.service";
import {
  SCHEDULED_MESSAGE_PORT,
  type ScheduledMessagePort,
} from "../contracts/scheduled-message.v1";
import { MessagingOutboundService } from "../messaging/messaging-outbound.service";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeService } from "../realtime/realtime.service";
import { ChatPortsModule } from "./chat-ports.module";
export const CHAT_SCHEDULES_ADMISSION = Symbol("CHAT_SCHEDULES_ADMISSION");
type Admission = () => boolean;
@Injectable()
class PreparedWorker extends ScheduleExecutorService {
  constructor(
    @Inject(PrismaService) prisma: PrismaService,
    @Inject(SCHEDULED_MESSAGE_PORT) outbound: ScheduledMessagePort,
    @Inject(RealtimeService) realtime: RealtimeService,
    @Inject(ConfigService) config: ConfigService,
    @Inject(CHAT_SCHEDULES_ADMISSION) admission: Admission,
  ) {
    super(prisma, outbound, realtime, config, admission);
  }
  override onApplicationBootstrap() {
    if (process.env.TRIXUS_SCHEDULE_PROCESSOR_ENABLED === "true") super.onApplicationBootstrap();
  }
}
@Module({})
export class ChatSchedulesModule {
  constructor(@Inject(CHAT_SCHEDULES_ADMISSION) _admission: Admission) {}
  static register(admission: Admission = () => false): DynamicModule {
    return {
      module: ChatSchedulesModule,
      imports: [ChatPortsModule],
      providers: [
        { provide: CHAT_SCHEDULES_ADMISSION, useValue: admission },
        { provide: SCHEDULED_MESSAGE_PORT, useExisting: MessagingOutboundService },
        { provide: ScheduleExecutorService, useClass: PreparedWorker },
      ],
    };
  }
}
