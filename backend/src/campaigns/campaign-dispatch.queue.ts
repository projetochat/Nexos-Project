import type Redis from "ioredis";
import { Inject, Injectable, OnApplicationShutdown } from "@nestjs/common";
import { JobsOptions, Queue } from "bullmq";
import { RedisConnectionFactory } from "../queue/messaging-outbound.queue";

export const CAMPAIGN_DISPATCH_QUEUE = "campaign-dispatch";

export type CampaignDispatchJob =
  | { kind: "campaign.prepare"; tenantId: string; campaignId: string }
  | { kind: "campaign.recipient.send"; tenantId: string; campaignId: string; recipientId: string }
  | { kind: "campaign.finalize"; tenantId: string; campaignId: string }
  | { kind: "campaign.cancel"; tenantId: string; campaignId: string };

export const CAMPAIGN_RETRY_DELAY_MS = 2_000;

const CAMPAIGN_JOB_OPTIONS: JobsOptions = {
  attempts: 3,
  backoff: { type: "exponential", delay: CAMPAIGN_RETRY_DELAY_MS },
  removeOnComplete: { age: 86_400, count: 1_000 },
  removeOnFail: false,
};

@Injectable()
export class CampaignDispatchQueue implements OnApplicationShutdown {
  private stopping = false;
  private connection: Redis | null = null;
  private queue: Queue<CampaignDispatchJob> | null = null;

  constructor(@Inject(RedisConnectionFactory) private readonly redis: RedisConnectionFactory) {}

  enabled() {
    return this.redis.enabled();
  }

  async enqueue(job: CampaignDispatchJob, options: JobsOptions = {}) {
    const jobId = campaignJobId(job) ?? (options.jobId ? String(options.jobId) : undefined);
    const queue = this.getQueue();
    if (jobId) {
      const existing = await queue.getJob(jobId);
      if (existing) {
        const state = await existing.getState();
        if (state === "completed" || state === "failed") await existing.remove();
      }
    }
    return queue.add(job.kind, job, {
      ...CAMPAIGN_JOB_OPTIONS,
      ...options,
      ...(jobId ? { jobId } : {}),
    });
  }

  async health() {
    if (!this.redis.enabled()) return { ok: false, configured: false };
    const connection = this.redis.createConnection("trixus-campaign-redis-health");
    try {
      const pong = await connection.ping();
      return { ok: pong === "PONG", configured: true };
    } finally {
      await connection.quit();
    }
  }

  getQueue() {
    if (this.stopping || !this.redis.enabled())
      throw new Error("Trixus queue is disabled or stopping.");
    if (!this.queue) {
      const connection = this.redis.createConnection("trixus-campaign-queue");
      try {
        this.queue = new Queue<CampaignDispatchJob>(CAMPAIGN_DISPATCH_QUEUE, { connection });
        this.connection = connection;
      } catch (error) {
        connection.disconnect();
        throw error;
      }
    }
    return this.queue;
  }

  async onApplicationShutdown() {
    this.stopping = true;
    try {
      await this.queue?.close();
    } finally {
      this.queue = null;
      this.connection?.disconnect();
      this.connection = null;
    }
  }
}

export function campaignJobId(job: CampaignDispatchJob): string | undefined {
  if (job.kind === "campaign.recipient.send") return `campaign-recipient-${job.recipientId}`;
  // Preparation and finalization are recurring coordination jobs. Reusing their ID while
  // completed jobs are retained makes BullMQ ignore the next cycle, stalling campaigns.
  return undefined;
}
