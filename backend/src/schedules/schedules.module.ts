import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { ConfigModule } from "@nestjs/config";
import { MessagingModule } from "../messaging/messaging.module";
import { RealtimeModule } from "../realtime/realtime.module";
import { ScheduleExecutorService } from "./schedule-executor.service";
import { SchedulesController } from "./schedules.controller";
import { SCHEDULED_MESSAGE_PORT } from "../contracts/scheduled-message.v1";
import { MessagingOutboundService } from "../messaging/messaging-outbound.service";

// Preserve legacy imports while independent services avoid the legacy composition.
export { SchedulesController } from "./schedules.controller";
@Module({
  imports: [AuthModule, ConfigModule, MessagingModule, RealtimeModule],
  controllers: [SchedulesController],
  providers: [
    { provide: SCHEDULED_MESSAGE_PORT, useExisting: MessagingOutboundService },
    ScheduleExecutorService,
  ],
  exports: [ScheduleExecutorService],
})
export class SchedulesModule {}
