import { ConversationRoutingCoordinator } from "../conversations/conversation-routing-coordinator.service";
import { MessagingMediaCleanupProcessor } from "./messaging-media-cleanup.processor";
import { ConversationRoutingPresence } from "../conversations/conversation-routing-presence.service";
import { MessagingRetentionProducer } from "./messaging-retention.producer";
import { MessagingHistoryImportProducer } from "./messaging-history-import.producer";
import { TicketEventBridgeController } from "./ticket-event-bridge.controller";
import { DirectoryEventOutboxWorker } from "./directory-event-outbox.worker";
import { DirectoryRemoteBridge } from "../directory/directory-remote-bridge";
import { DirectoryBridgeController } from "./directory-bridge.controller";
import { ProductConnectionLicenseService } from "../platform/product-connection-license.service";
import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { AuthModule } from "../auth/auth.module";
import { EmailModule } from "../email/email.module";
import { PrismaModule } from "../prisma/prisma.module";
import { PlatformModule } from "../platform/platform.module";
import { QueueModule } from "../queue/queue.module";
import { RealtimeModule } from "../realtime/realtime.module";
import { GroupsSyncService } from "../conversations/groups-sync.service";
import { DevelopmentMessagingProvider } from "./development-messaging.provider";
import { ContactProfilePictureSyncService } from "./contact-profile-picture-sync.service";
import { EvolutionClient } from "./evolution/evolution.client";
import { EvolutionMessagingProvider } from "./evolution/evolution-messaging.provider";
import { EvolutionQrCodeStore } from "./evolution/evolution-qr-code.store";
import { EvolutionStartupService } from "./evolution/evolution-startup.service";
import { EvolutionWebhookController } from "./evolution/evolution-webhook.controller";
import { EvolutionWebhookTranslator } from "./evolution/evolution-webhook.translator";
import { MessagingMediaStorageService } from "./media/messaging-media-storage.service";
import { MessagingMediaCleanupService } from "./messaging-media-cleanup.service";
import { VoiceAudioTranscoderService } from "./media/voice-audio-transcoder.service";
import { MessagingConnectionsController } from "./messaging-connections.controller";
import { MessagingConnectionsService } from "./messaging-connections.service";
import { MessagingInboundService } from "./messaging-inbound.service";
import { MessagingHistoryImportService } from "./messaging-history-import.service";
import { MessagingOutboundService } from "./messaging-outbound.service";
import { MessagingOutboundWorker } from "./messaging-outbound.worker";
import { MessagingProviderRegistry } from "./messaging-provider.registry";
import { MessagingReactionService } from "./messaging-reaction.service";
import { MessagingStatusService } from "./messaging-status.service";
import { SenderDisplayNameService } from "./sender-display-name.service";
import { MessagingServicePauseService } from "./messaging-service-pause.service";

@Module({
  imports: [
    AuthModule,
    EmailModule,
    PrismaModule,
    QueueModule,
    RealtimeModule,
    PlatformModule,
    JwtModule.register({}),
  ],
  controllers: [
    DirectoryBridgeController,
    TicketEventBridgeController,
    MessagingConnectionsController,
    EvolutionWebhookController,
  ],
  providers: [
    ConversationRoutingCoordinator,
    ConversationRoutingPresence,
    DirectoryRemoteBridge,
    DirectoryEventOutboxWorker,
    ProductConnectionLicenseService,
    DevelopmentMessagingProvider,
    EvolutionClient,
    EvolutionStartupService,
    EvolutionMessagingProvider,
    EvolutionQrCodeStore,
    EvolutionWebhookTranslator,
    MessagingConnectionsService,
    MessagingServicePauseService,
    { provide: MessagingRetentionProducer, useExisting: MessagingServicePauseService },
    MessagingProviderRegistry,
    MessagingMediaStorageService,
    MessagingMediaCleanupService,
    { provide: MessagingMediaCleanupProcessor, useExisting: MessagingMediaCleanupService },
    VoiceAudioTranscoderService,
    MessagingOutboundService,
    SenderDisplayNameService,
    MessagingOutboundWorker,
    MessagingInboundService,
    MessagingHistoryImportService,
    { provide: MessagingHistoryImportProducer, useExisting: MessagingHistoryImportService },
    ContactProfilePictureSyncService,
    MessagingReactionService,
    MessagingStatusService,
    GroupsSyncService,
  ],
  exports: [
    ConversationRoutingCoordinator,
    ConversationRoutingPresence,
    MessagingOutboundService,
    MessagingInboundService,
    MessagingHistoryImportService,
    MessagingReactionService,
    MessagingStatusService,
    MessagingConnectionsService,
    MessagingMediaStorageService,
    ContactProfilePictureSyncService,
    EvolutionClient,
    GroupsSyncService,
  ],
})
export class MessagingModule {}
