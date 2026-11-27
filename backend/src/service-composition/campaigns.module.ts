import { Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { AccessValidationModule } from "../auth/access-validation.module";
import { QueueProducerModule } from "../queue/queue-producer.module";
import { RealtimeProducerModule } from "../realtime/realtime-producer.module";
import { CampaignsController } from "../campaigns/campaigns.controller";
import { CampaignsService } from "../campaigns/campaigns.service";
import { CampaignDispatchQueue } from "../campaigns/campaign-dispatch.queue";
import { PlanEntitlementService } from "../platform/plan-entitlement.service";
import { MessagingMediaStorageService } from "../messaging/media/messaging-media-storage.service";
@Module({
  imports: [PrismaModule, AccessValidationModule, QueueProducerModule, RealtimeProducerModule],
  controllers: [CampaignsController],
  providers: [
    CampaignsService,
    CampaignDispatchQueue,
    PlanEntitlementService,
    MessagingMediaStorageService,
  ],
})
export class CampaignsApiModule {}
