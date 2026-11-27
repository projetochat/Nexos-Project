import { MetaAppStore } from "../messaging/meta/meta-app-store.service";
import { MetaRuntime } from "../messaging/meta/meta-runtime.service";
import { MetaCredentialsService } from "../messaging/meta/meta-credentials.service";
import { MetaConnectionService } from "../messaging/meta/meta-connection.service";
import { MetaMessagingProvider } from "../messaging/meta/meta-messaging.provider";
import { BotFlowRuntime } from "../bot-flows/bot-flow-runtime.service";
import { ConversationRoutingCoordinator } from "../conversations/conversation-routing-coordinator.service";
import { Module } from "@nestjs/common";
import { ConversationRoutingPresence } from "../conversations/conversation-routing-presence.service";
import { PrismaModule } from "../prisma/prisma.module";
import { QueueProducerModule } from "../queue/queue-producer.module";
import { EmailModule } from "../email/email.module";
import { RealtimeProducerModule } from "../realtime/realtime-producer.module";
import { DevelopmentMessagingProvider } from "../messaging/development-messaging.provider";
import { EvolutionClient } from "../messaging/evolution/evolution.client";
import { EvolutionMessagingProvider } from "../messaging/evolution/evolution-messaging.provider";
import { EvolutionQrCodeStore } from "../messaging/evolution/evolution-qr-code.store";
import { EvolutionWebhookTranslator } from "../messaging/evolution/evolution-webhook.translator";
import { MessagingConnectionsService } from "../messaging/messaging-connections.service";
import { MessagingProviderRegistry } from "../messaging/messaging-provider.registry";
import { MessagingMediaStorageService } from "../messaging/media/messaging-media-storage.service";
import { VoiceAudioTranscoderService } from "../messaging/media/voice-audio-transcoder.service";
import { MessagingOutboundService } from "../messaging/messaging-outbound.service";
import { SenderDisplayNameService } from "../messaging/sender-display-name.service";
import { MessagingInboundService } from "../messaging/messaging-inbound.service";
import { ContactProfilePictureSyncService } from "../messaging/contact-profile-picture-sync.service";
import { MessagingReactionService } from "../messaging/messaging-reaction.service";
import { MessagingStatusService } from "../messaging/messaging-status.service";
import { GroupsSyncService } from "../conversations/groups-sync.service";
import { ProductConnectionLicenseService } from "../platform/product-connection-license.service";
import { PlanEntitlementService } from "../platform/plan-entitlement.service";
import { MessagesService } from "../conversations/messages.service";
import { ConversationPurgeService } from "../conversations/conversation-purge.service";
import { MessageMediaRecoveryService } from "../conversations/message-media-recovery.service";
import { MessagingHistoryImportProducer } from "../messaging/messaging-history-import.producer";
import { MessagingRetentionProducer } from "../messaging/messaging-retention.producer";
import { MessagingMediaCleanupProcessor } from "../messaging/messaging-media-cleanup.processor";

@Module({
  imports: [PrismaModule, QueueProducerModule, EmailModule, RealtimeProducerModule],
  providers: [
    MetaAppStore,
    MetaRuntime,
    MetaCredentialsService,
    MetaConnectionService,
    MetaMessagingProvider,
    BotFlowRuntime,
    ConversationRoutingCoordinator,
    ConversationRoutingPresence,
    DevelopmentMessagingProvider,
    EvolutionClient,
    EvolutionMessagingProvider,
    EvolutionQrCodeStore,
    EvolutionWebhookTranslator,
    MessagingConnectionsService,
    MessagingProviderRegistry,
    MessagingMediaStorageService,
    VoiceAudioTranscoderService,
    MessagingOutboundService,
    SenderDisplayNameService,
    MessagingInboundService,
    ContactProfilePictureSyncService,
    MessagingReactionService,
    MessagingStatusService,
    GroupsSyncService,
    ProductConnectionLicenseService,
    PlanEntitlementService,
    MessagesService,
    ConversationPurgeService,
    MessageMediaRecoveryService,
    MessagingHistoryImportProducer,
    MessagingRetentionProducer,
    MessagingMediaCleanupProcessor,
  ],
  exports: [
    MetaAppStore,
    MetaRuntime,
    MetaCredentialsService,
    MetaConnectionService,
    MetaMessagingProvider,
    BotFlowRuntime,
    ConversationRoutingCoordinator,
    ConversationRoutingPresence,
    DevelopmentMessagingProvider,
    EvolutionClient,
    EvolutionMessagingProvider,
    EvolutionQrCodeStore,
    EvolutionWebhookTranslator,
    MessagingConnectionsService,
    MessagingProviderRegistry,
    MessagingMediaStorageService,
    VoiceAudioTranscoderService,
    MessagingOutboundService,
    SenderDisplayNameService,
    MessagingInboundService,
    ContactProfilePictureSyncService,
    MessagingReactionService,
    MessagingStatusService,
    GroupsSyncService,
    ProductConnectionLicenseService,
    PlanEntitlementService,
    MessagesService,
    ConversationPurgeService,
    MessageMediaRecoveryService,
    MessagingHistoryImportProducer,
    MessagingRetentionProducer,
    MessagingMediaCleanupProcessor,
    QueueProducerModule,
    RealtimeProducerModule,
  ],
})
export class ChatPortsModule {}
