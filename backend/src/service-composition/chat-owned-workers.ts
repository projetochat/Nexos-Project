import { Injectable } from "@nestjs/common";
import { MessagingOutboundWorker } from "../messaging/messaging-outbound.worker";
import { OutboxPollerService } from "../queue/outbox-poller.service";
import { MessagingHistoryImportService } from "../messaging/messaging-history-import.service";
import { MessagingServicePauseService } from "../messaging/messaging-service-pause.service";
import { MessagingMediaCleanupService } from "../messaging/messaging-media-cleanup.service";
import { CampaignDispatchWorker } from "../campaigns/campaign-dispatch.worker";
@Injectable()
export class PreparedOutboundWorker extends MessagingOutboundWorker {
  override onApplicationBootstrap() {
    if (process.env.TRIXUS_CHAT_OUTBOUND_ENABLED === "true") super.onApplicationBootstrap();
  }
}
@Injectable()
export class PreparedOutboxPoller extends OutboxPollerService {
  override onApplicationBootstrap() {
    if (process.env.TRIXUS_CHAT_OUTBOUND_ENABLED === "true") super.onApplicationBootstrap();
  }
}
@Injectable()
export class PreparedHistoryWorker extends MessagingHistoryImportService {
  protected override workerEnabled() {
    return process.env.TRIXUS_CHAT_MAINTENANCE_ENABLED === "true" && super.workerEnabled();
  }
}
@Injectable()
export class PreparedReplayWorker extends MessagingServicePauseService {
  protected override replayWorkerEnabled() {
    return process.env.TRIXUS_CHAT_MAINTENANCE_ENABLED === "true" && super.replayWorkerEnabled();
  }
}
@Injectable()
export class PreparedMediaCleanupWorker extends MessagingMediaCleanupService {
  override onApplicationBootstrap() {
    if (process.env.TRIXUS_CHAT_MAINTENANCE_ENABLED === "true") super.onApplicationBootstrap();
  }
}
@Injectable()
export class PreparedCampaignWorker extends CampaignDispatchWorker {
  override async onModuleInit() {
    if (process.env.TRIXUS_CAMPAIGNS_PROCESSOR_ENABLED === "true") await super.onModuleInit();
  }
}
