import { PreparedCampaignWorker } from "./chat-owned-workers";
import { Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { QueueProducerModule } from "../queue/queue-producer.module";
import { RealtimeProducerModule } from "../realtime/realtime-producer.module";
import { CampaignsService } from "../campaigns/campaigns.service";
import { CampaignDispatchQueue } from "../campaigns/campaign-dispatch.queue";
import { CampaignDispatchWorker } from "../campaigns/campaign-dispatch.worker";
import { PlanEntitlementService } from "../platform/plan-entitlement.service";
import { MessagingMediaStorageService } from "../messaging/media/messaging-media-storage.service";
@Module({
  imports: [PrismaModule, QueueProducerModule, RealtimeProducerModule],
  controllers: [],
  providers: [
    CampaignsService,
    CampaignDispatchQueue,
    { provide: CampaignDispatchWorker, useClass: PreparedCampaignWorker },
    PlanEntitlementService,
    MessagingMediaStorageService,
  ],
})
export class CampaignsProcessorModule {}
