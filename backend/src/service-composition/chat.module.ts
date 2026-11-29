import { CallMediaAuthorityController } from "../calls/group/media-authority.controller";
import { GroupCallTranscriptionService } from "../calls/group/group-call-transcription.service";
import {
  GroupCallController,
  GroupCallPublicController,
} from "../calls/group/group-call.controller";
import { GroupCallService } from "../calls/group/group-call.service";
import {
  CallHistoryController,
  CallTranscriptionController,
  CallTranscriptionPublicController,
  CallTranscriptionSettingsController,
} from "../calls/call-transcription.controller";
import { CallTranscriptionService } from "../calls/call-transcription.service";
import { NativeCallController, NativeCallPublicController } from "../calls/native-call.controller";
import { NativeCallService } from "../calls/native-call.service";
import { AiRuntimeModule } from "../ai/ai-runtime.module";
import { AudioTranscriptionController } from "../conversations/audio-transcription.controller";
import { AudioTranscriptionService } from "../conversations/audio-transcription.service";
import { HistoryRetentionController } from "../conversations/history-retention.controller";
import { HistoryRetentionService } from "../conversations/history-retention.service";
import {
  MetaConfigurationController,
  MetaOAuthCallbackController,
} from "../messaging/meta/meta-configuration.controller";
import { ChatKanbanController } from "../conversations/chat-kanban.controller";
import { ChatKanbanService } from "../conversations/chat-kanban.service";
import { BotFlowController } from "../bot-flows/bot-flow.controller";
import { BotFlowService } from "../bot-flows/bot-flow.service";
import { ChatWaitingController } from "../conversations/chat-waiting.controller";
import { ChatWaitingService } from "../conversations/chat-waiting.service";
import { OnboardingController } from "../onboarding/onboarding.controller";
import { OnboardingService } from "../onboarding/onboarding.service";
import { AiController } from "../ai/ai.controller";
import { AiService } from "../ai/ai.service";
import { AiProviderService } from "../ai/ai-provider.service";
import { AiCredentialEncryptionService } from "../ai/ai-credential-encryption.service";
import { DirectoryBridgeController } from "../messaging/directory-bridge.controller";
import { Module } from "@nestjs/common";
import { ChatPortsModule } from "./chat-ports.module";
import { AccessValidationModule } from "../auth/access-validation.module";
import { ConversationsController } from "../conversations/conversations.controller";
import { ContactActionsController } from "../conversations/contact-actions.controller";
import { MessagesController } from "../conversations/messages.controller";
import { GroupsController } from "../conversations/groups.controller";
import { LeadsController } from "../leads/leads.controller";
import { QuickRepliesController } from "../quick-replies/quick-replies.controller";
import { MessagingConnectionsController } from "../messaging/messaging-connections.controller";
@Module({
  imports: [AiRuntimeModule, ChatPortsModule, AccessValidationModule],
  controllers: [
    CallMediaAuthorityController,
    GroupCallController,
    GroupCallPublicController,
    CallHistoryController,
    CallTranscriptionSettingsController,
    CallTranscriptionController,
    CallTranscriptionPublicController,
    NativeCallController,
    NativeCallPublicController,
    AudioTranscriptionController,
    HistoryRetentionController,
    MetaConfigurationController,
    MetaOAuthCallbackController,
    ChatKanbanController,
    BotFlowController,
    OnboardingController,
    AiController,
    DirectoryBridgeController,
    ChatWaitingController,
    ConversationsController,
    ContactActionsController,
    MessagesController,
    GroupsController,
    LeadsController,
    QuickRepliesController,
    MessagingConnectionsController,
  ],
  providers: [
    GroupCallTranscriptionService,
    GroupCallService,
    CallTranscriptionService,
    NativeCallService,
    AudioTranscriptionService,
    HistoryRetentionService,
    ChatKanbanService,
    BotFlowService,
    ChatWaitingService,
    OnboardingService,
  ],
})
export class ChatApiModule {}
