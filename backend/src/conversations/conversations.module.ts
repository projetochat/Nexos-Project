import { PlanEntitlementService } from "../platform/plan-entitlement.service";
import { AudioTranscriptionController } from "./audio-transcription.controller";
import { AudioTranscriptionService } from "./audio-transcription.service";
import { HistoryRetentionController } from "./history-retention.controller";
import { HistoryRetentionService } from "./history-retention.service";
import { ChatWaitingController } from "./chat-waiting.controller";
import { ChatWaitingService } from "./chat-waiting.service";
import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { MessagingModule } from "../messaging/messaging.module";
import { PrismaModule } from "../prisma/prisma.module";
import { RealtimeModule } from "../realtime/realtime.module";
import { ConversationsController } from "./conversations.controller";
import { GroupsController } from "./groups.controller";
import { MessagesController } from "./messages.controller";
import { MessagesService } from "./messages.service";
import { ContactActionsController } from "./contact-actions.controller";
import { ConversationPurgeService } from "./conversation-purge.service";
import { MessageMediaRecoveryService } from "./message-media-recovery.service";

@Module({
  imports: [AuthModule, PrismaModule, MessagingModule, RealtimeModule],
  controllers: [
    AudioTranscriptionController,
    HistoryRetentionController,
    ChatWaitingController,
    ConversationsController,
    ContactActionsController,
    MessagesController,
    GroupsController,
  ],
  providers: [
    PlanEntitlementService,
    AudioTranscriptionService,
    HistoryRetentionService,
    ChatWaitingService,
    MessagesService,
    ConversationPurgeService,
    MessageMediaRecoveryService,
  ],
  exports: [MessagesService, ConversationPurgeService],
})
export class ConversationsModule {}
