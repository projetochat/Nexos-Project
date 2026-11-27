import { Module, Injectable } from "@nestjs/common";
import { ScheduleExecutorService } from "../schedules/schedule-executor.service";
import { SCHEDULED_MESSAGE_PORT } from "../contracts/scheduled-message.v1";
import { MessagingOutboundService } from "../messaging/messaging-outbound.service";

import { ChatPortsModule } from "./chat-ports.module";
@Injectable()
class PreparedWorker extends ScheduleExecutorService {
  override async onApplicationBootstrap() {
    if (process.env.TRIXUS_SCHEDULE_PROCESSOR_ENABLED === "true")
      await super.onApplicationBootstrap();
  }
}
@Module({
  imports: [ChatPortsModule],
  providers: [
    { provide: SCHEDULED_MESSAGE_PORT, useExisting: MessagingOutboundService },
    { provide: ScheduleExecutorService, useClass: PreparedWorker },
  ],
})
export class ChatSchedulesModule {}
