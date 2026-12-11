import { DynamicModule, Inject, Module } from "@nestjs/common";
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
import { PrismaService } from "../prisma/prisma.service";
import { EvolutionClient } from "../messaging/evolution/evolution.client";
import { EvolutionWebhookTranslator } from "../messaging/evolution/evolution-webhook.translator";
import { MessagingInboundService } from "../messaging/messaging-inbound.service";
import { MessagingReactionService } from "../messaging/messaging-reaction.service";
import { MessagingStatusService } from "../messaging/messaging-status.service";
import { MessagingMediaStorageService } from "../messaging/media/messaging-media-storage.service";
import { RealtimePublisher } from "../realtime/realtime.publisher";

export const CHAT_MAINTENANCE_ADMISSION = Symbol("CHAT_MAINTENANCE_ADMISSION");
type Admission = () => boolean;
@Module({})
export class ChatMaintenanceModule {
  constructor(@Inject(CHAT_MAINTENANCE_ADMISSION) _admission: Admission) {}
  static register(admission: Admission = () => false): DynamicModule {
    return {
      module: ChatMaintenanceModule,
      imports: [ChatPortsModule],
      providers: [
        { provide: CHAT_MAINTENANCE_ADMISSION, useValue: admission },
        {
          provide: MessagingHistoryImportService,
          inject: [
            PrismaService,
            EvolutionClient,
            EvolutionWebhookTranslator,
            MessagingInboundService,
            RealtimePublisher,
            CHAT_MAINTENANCE_ADMISSION,
          ],
          useFactory: (
            prisma: PrismaService,
            evolution: EvolutionClient,
            translator: EvolutionWebhookTranslator,
            inbound: MessagingInboundService,
            realtime: RealtimePublisher,
            gate: Admission,
          ) => new PreparedHistoryWorker(prisma, evolution, translator, inbound, realtime, gate),
        },
        {
          provide: MessagingServicePauseService,
          inject: [
            PrismaService,
            MessagingInboundService,
            MessagingReactionService,
            MessagingStatusService,
            EvolutionClient,
            CHAT_MAINTENANCE_ADMISSION,
          ],
          useFactory: (
            prisma: PrismaService,
            inbound: MessagingInboundService,
            reactions: MessagingReactionService,
            status: MessagingStatusService,
            evolution: EvolutionClient,
            gate: Admission,
          ) => new PreparedReplayWorker(prisma, inbound, reactions, status, evolution, gate),
        },
        {
          provide: MessagingMediaCleanupService,
          inject: [PrismaService, MessagingMediaStorageService, CHAT_MAINTENANCE_ADMISSION],
          useFactory: (
            prisma: PrismaService,
            storage: MessagingMediaStorageService,
            gate: Admission,
          ) => new PreparedMediaCleanupWorker(prisma, storage, gate),
        },
        {
          provide: MessagingPendingStatusWorker,
          inject: [MessagingStatusService, CHAT_MAINTENANCE_ADMISSION],
          useFactory: (status: MessagingStatusService, gate: Admission) =>
            new MessagingPendingStatusWorker(status, gate),
        },
      ],
    };
  }
}
