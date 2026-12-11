import { deferWithReceipt } from "../processing/bull-deferral-receipt";
import type { ProcessorAdmission } from "../processing/ownership-admission";
import { DeferralReceiptCoordinator } from "../processing/deferral-receipt";
import type Redis from "ioredis";
import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { DelayedError, Job, Worker } from "bullmq";
import { readCampaignRuntimeConfig } from "./campaign-config";
import {
  CAMPAIGN_DISPATCH_QUEUE,
  CAMPAIGN_RETRY_DELAY_MS,
  CampaignDispatchJob,
  CampaignDispatchQueue,
} from "./campaign-dispatch.queue";
import { CampaignsService } from "./campaigns.service";
import { RedisConnectionFactory } from "../queue/messaging-outbound.queue";

@Injectable()
export class CampaignDispatchWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CampaignDispatchWorker.name);
  private stopping = false;
  private bootstrap?: Promise<void>;
  private unsubscribeAdmission?: () => void;
  private pauseTask?: Promise<void>;
  private workerRun?: Promise<void>;
  private readonly activeJobs = new Set<Promise<unknown>>();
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
    @Optional() private readonly ownershipAdmission?: ProcessorAdmission,
  ) {}

  private admitted() {
    if (this.stopping) return false;
    try {
      return this.ownershipAdmission ? this.ownershipAdmission.canStartWork() === true : true;
    } catch {
      return false;
    }
  }
  private admissionFailure(event: string) {
    try {
      this.logger.error({ event });
    } catch {
      /* Diagnostics must not prevent closure. */
    }
  }
  private blockAdmission() {
    this.stopping = true;
    if (this.pauseTask) return;
    try {
      this.pauseTask = this.worker?.pause(true) ?? Promise.resolve();
    } catch {
      this.pauseTask = Promise.reject(new Error("LOCAL_PAUSE_FAILED"));
    }
    this.pauseTask = this.pauseTask.catch(() => {
      this.admissionFailure("campaign.local_pause.failed");
      this.ownershipAdmission?.block("CLOSED");
      return new Promise<void>(() => undefined);
    });
  }
  private async deferBeforeDomain(job: Job<CampaignDispatchJob>): Promise<never> {
    this.blockAdmission();
    await this.pauseTask;
    const receipt = new DeferralReceiptCoordinator(async () => {
      try {
        if (!job.token) throw new Error("HELD_JOB_TOKEN_REQUIRED");
        // Reuse the existing campaign backoff delay, without consuming an attempt.
        if (!this.worker) throw new Error("HELD_WORKER_REQUIRED");
        await deferWithReceipt(this.worker, job, Date.now() + CAMPAIGN_RETRY_DELAY_MS);
      } catch (error) {
        this.admissionFailure("campaign.deferral.receipt_unknown");
        throw error;
      }
    });
    await receipt.start();
    throw new DelayedError();
  }

  onModuleInit() {
    if (!this.admitted()) return;
    return (this.bootstrap ??= this.startWorker());
  }
  private async startWorker() {
    if (!this.redis.enabled()) {
      this.logger.warn({ event: "campaign.worker.disabled", reason: "queue_disabled" });
      return;
    }
    if (this.ownershipAdmission)
      this.unsubscribeAdmission = this.ownershipAdmission.onBlocked(() => this.blockAdmission());
    if (!this.admitted()) {
      this.blockAdmission();
      return;
    }
    await this.recoverStaleRecipients();
    if (!this.admitted()) return;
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
          autorun: !this.ownershipAdmission,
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
    if (this.ownershipAdmission) {
      if (!this.admitted()) {
        this.blockAdmission();
        return;
      }
      this.workerRun = this.worker.run().catch(() => {
        this.admissionFailure("campaign.worker_run.failed");
        this.ownershipAdmission?.block("CLOSED");
        this.blockAdmission();
      });
    }
    if (!this.admitted()) return;
    this.recoveryTimer = setInterval(() => void this.recoverStaleRecipients(), 30_000);
    this.recoveryTimer.unref?.();
  }

  async onModuleDestroy() {
    this.stopping = true;
    this.unsubscribeAdmission?.();
    if (this.ownershipAdmission) this.blockAdmission();
    if (this.recoveryTimer) clearInterval(this.recoveryTimer);
    this.recoveryTimer = null;
    try {
      await Promise.all([this.worker?.close(), this.recovery, this.bootstrap]);
    } finally {
      await Promise.allSettled([this.pauseTask, this.workerRun, this.bootstrap, this.recovery]);
      while (this.activeJobs.size) await Promise.allSettled([...this.activeJobs]);
      this.worker = null;
      this.connection?.disconnect();
      this.connection = null;
    }
  }

  private recoverStaleRecipients() {
    if (!this.admitted() || this.recovery) return this.recovery ?? Promise.resolve();
    const task = this.performRecovery();
    this.recovery = task;
    const settled = () => {
      if (this.recovery === task) this.recovery = undefined;
    };
    void task.then(settled, settled);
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

  private handle(job: Job<CampaignDispatchJob>) {
    const task = this.handleAdmitted(job);
    this.activeJobs.add(task);
    const settled = () => {
      this.activeJobs.delete(task);
    };
    void task.then(settled, settled);
    return task;
  }
  private async handleAdmitted(job: Job<CampaignDispatchJob>) {
    if (this.ownershipAdmission && !this.admitted()) return this.deferBeforeDomain(job);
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
