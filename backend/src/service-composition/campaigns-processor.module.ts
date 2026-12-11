import { ConfigService } from "@nestjs/config";
import type { ProcessorAdmission } from "../processing/ownership-admission";
import { RedisConnectionFactory } from "../queue/messaging-outbound.queue";
import { PreparedCampaignWorker } from "./chat-owned-workers";
import { DynamicModule, Inject, Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { QueueProducerModule } from "../queue/queue-producer.module";
import { RealtimeProducerModule } from "../realtime/realtime-producer.module";
import { CampaignsService } from "../campaigns/campaigns.service";
import { CampaignDispatchQueue } from "../campaigns/campaign-dispatch.queue";
import { CampaignDispatchWorker } from "../campaigns/campaign-dispatch.worker";
import { PlanEntitlementService } from "../platform/plan-entitlement.service";
import { MessagingMediaStorageService } from "../messaging/media/messaging-media-storage.service";
export const CAMPAIGNS_PROCESSOR_ADMISSION = Symbol("CAMPAIGNS_PROCESSOR_ADMISSION");
const denied: ProcessorAdmission = {
  canStartWork: () => false,
  onBlocked: () => () => undefined,
  block: () => undefined,
};
@Module({})
export class CampaignsProcessorModule {
  constructor(@Inject(CAMPAIGNS_PROCESSOR_ADMISSION) _admission: ProcessorAdmission) {}
  static register(admission: ProcessorAdmission = denied): DynamicModule {
    return {
      module: CampaignsProcessorModule,
      imports: [PrismaModule, QueueProducerModule, RealtimeProducerModule],
      controllers: [],
      providers: [
        { provide: CAMPAIGNS_PROCESSOR_ADMISSION, useValue: admission },
        CampaignsService,
        CampaignDispatchQueue,
        PlanEntitlementService,
        MessagingMediaStorageService,
        {
          provide: CampaignDispatchWorker,
          inject: [
            ConfigService,
            RedisConnectionFactory,
            CampaignDispatchQueue,
            CampaignsService,
            CAMPAIGNS_PROCESSOR_ADMISSION,
          ],
          useFactory: (
            config: ConfigService,
            redis: RedisConnectionFactory,
            queue: CampaignDispatchQueue,
            campaigns: CampaignsService,
            gate: ProcessorAdmission,
          ) => new PreparedCampaignWorker(config, redis, queue, campaigns, gate),
        },
      ],
    };
  }
}
