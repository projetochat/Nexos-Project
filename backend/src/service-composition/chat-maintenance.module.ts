import { Module } from "@nestjs/common";
import { ChatPortsModule } from "./chat-ports.module";
import { MessagingHistoryImportService } from "../messaging/messaging-history-import.service";
import { MessagingServicePauseService } from "../messaging/messaging-service-pause.service";
import { MessagingMediaCleanupService } from "../messaging/messaging-media-cleanup.service";
import { MessagingPendingStatusWorker } from "../messaging/messaging-pending-status.worker";
import {
  PreparedHistoryWorker,
  PreparedReplayWorker,
  PreparedMediaCleanupWorker,
} from "./chat-owned-workers";
@Module({
  imports: [ChatPortsModule],
  providers: [
    { provide: MessagingHistoryImportService, useClass: PreparedHistoryWorker },
    { provide: MessagingServicePauseService, useClass: PreparedReplayWorker },
    { provide: MessagingMediaCleanupService, useClass: PreparedMediaCleanupWorker },
    MessagingPendingStatusWorker,
  ],
})
export class ChatMaintenanceModule {}
