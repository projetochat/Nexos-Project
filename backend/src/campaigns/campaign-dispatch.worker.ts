import type Redis from "ioredis";
import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Job, Worker } from "bullmq";
import { readCampaignRuntimeConfig } from "./campaign-config";
import {
  CAMPAIGN_DISPATCH_QUEUE,
  CampaignDispatchJob,
  CampaignDispatchQueue,
} from "./campaign-dispatch.queue";
import { CampaignsService } from "./campaigns.service";
import { RedisConnectionFactory } from "../queue/messaging-outbound.queue";

@Injectable()
export class CampaignDispatchWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CampaignDispatchWorker.name);
  private stopping = false;
  private connection: Redis | null = null;
  private recovery?: Promise<void>;
  private worker: Worker<CampaignDispatchJob> | null = null;
  private recoveryTimer: NodeJS.Timeout | null = null;
  private recoveryRunning = false;

  constructor(
    @Inject(ConfigService) private readonly config: ConfigService,
    @Inject(RedisConnectionFactory) private readonly redis: RedisConnectionFactory,
    @Inject(CampaignDispatchQueue) private readonly queue: CampaignDispatchQueue,
    @Inject(CampaignsService) private readonly campaigns: CampaignsService,
  ) {}

  async onModuleInit() {
    if (!this.redis.enabled()) {
      this.logger.warn({ event: "campaign.worker.disabled", reason: "queue_disabled" });
      return;
    }
    await this.recoverStaleRecipients();
    const runtimeConfig = readCampaignRuntimeConfig(this.config);
    this.logger.log({
      event: "campaign.worker.config",
      campaignWorkerConcurrency: runtimeConfig.concurrency,
      campaignMessagesPerMinute: runtimeConfig.messagesPerMinute,
      campaignBatchSize: runtimeConfig.batchSize,
      campaignMaxRecipients: runtimeConfig.maxRecipients,
    });
    const connection = this.redis.createConnection("trixus-campaign-worker", { blocking: true });
    try {
      this.worker = new Worker<CampaignDispatchJob>(
        CAMPAIGN_DISPATCH_QUEUE,
        (job) => this.handle(job),
        {
          connection,
          concurrency: runtimeConfig.concurrency,
          limiter: {
            max: runtimeConfig.messagesPerMinute,
            duration: 60_000,
          },
        },
      );
      this.connection = connection;
    } catch (error) {
      connection.disconnect();
      throw error;
    }
    this.worker.on("failed", (job, error) => {
      this.logger.warn({
        event: "campaign.job.failed",
        jobId: job?.id,
        campaignId: job?.data.campaignId,
        kind: job?.data.kind,
        error: sanitizeError(error),
      });
    });
    this.recoveryTimer = setInterval(() => void this.recoverStaleRecipients(), 30_000);
    this.recoveryTimer.unref?.();
  }

  async onModuleDestroy() {
    this.stopping = true;
    if (this.recoveryTimer) clearInterval(this.recoveryTimer);
    this.recoveryTimer = null;
    try {
      await Promise.all([this.worker?.close(), this.recovery]);
    } finally {
      this.worker = null;
      this.connection?.disconnect();
      this.connection = null;
    }
  }

  private recoverStaleRecipients() {
    if (this.stopping || this.recovery) return this.recovery ?? Promise.resolve();
    const task = this.performRecovery();
    this.recovery = task;
    void task.finally(() => {
      if (this.recovery === task) this.recovery = undefined;
    });
    return task;
  }
  private async performRecovery() {
    if (this.recoveryRunning) return;
    this.recoveryRunning = true;
    try {
      await this.campaigns.recoverStaleRecipients();
      await this.campaigns.reconcileScheduledCampaigns();
    } catch (error) {
      this.logger.warn({
        event: "campaign.recovery.failed",
        error: sanitizeError(error),
      });
    } finally {
      this.recoveryRunning = false;
    }
  }

  private async handle(job: Job<CampaignDispatchJob>) {
    const data = job.data;
    if (data.kind === "campaign.prepare") return this.campaigns.prepareDispatch(data.campaignId);
    if (data.kind === "campaign.recipient.send") {
      return this.campaigns.dispatchRecipient(
        data.campaignId,
        data.recipientId,
        job.attemptsMade + 1,
      );
    }
    if (data.kind === "campaign.finalize") return this.campaigns.finalizeDispatch(data.campaignId);
    if (data.kind === "campaign.cancel") return this.campaigns.finishCancellation(data.campaignId);
    return null;
  }
}

function sanitizeError(error: unknown) {
  if (error instanceof Error) return error.message.slice(0, 500);
  return "Campaign job failed.";
}
