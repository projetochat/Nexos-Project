import { Inject, Injectable, OnModuleDestroy } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JobsOptions, Queue } from "bullmq";
import IORedis from "ioredis";

export const MESSAGING_OUTBOUND_QUEUE = "messaging-outbound";
export const MESSAGING_OUTBOUND_JOB = "send-message";
export const OUTBOX_MESSAGING_OUTBOUND_REQUESTED = "MESSAGING_OUTBOUND_REQUESTED";
export const OUTBOUND_DISPATCH_CLAIMED = "OUTBOUND_DISPATCH_CLAIMED";
export const OUTBOUND_PROVIDER_OUTCOME_UNKNOWN = "OUTBOUND_PROVIDER_OUTCOME_UNKNOWN";

export type MessagingOutboundJob = {
  tenantId: string;
  messageId: string;
  correlationId?: string;
};

export const OUTBOUND_JOB_OPTIONS: JobsOptions = {
  attempts: 5,
  backoff: { type: "exponential", delay: 1_000 },
  removeOnComplete: { age: 86_400, count: 1_000 },
  removeOnFail: false,
};

@Injectable()
export class RedisConnectionFactory {
  constructor(@Inject(ConfigService) private readonly config: ConfigService) {}

  enabled() {
    return this.config.get<string>("TRIXUS_QUEUE_ENABLED") !== "false";
  }

  redisUrl() {
    return this.config.get<string>("REDIS_URL") ?? "redis://localhost:6379";
  }

  createConnection(connectionName: string, options: { blocking?: boolean } = {}) {
    return new IORedis(this.redisUrl(), {
      connectionName,
      connectTimeout: 1_000,
      maxRetriesPerRequest: options.blocking ? null : 1,
      enableReadyCheck: false,
      retryStrategy: (times) => {
        if (!options.blocking && times > 2) return null;
        return Math.min(times * 250, 2_000);
      },
    });
  }
}

@Injectable()
export class MessagingOutboundQueue implements OnModuleDestroy {
  private queue: Queue<MessagingOutboundJob> | null = null;
  private connection: IORedis | null = null;
  private stopping = false;

  constructor(@Inject(RedisConnectionFactory) private readonly redis: RedisConnectionFactory) {}

  async enqueue(job: MessagingOutboundJob) {
    const queue = this.getQueue();
    const jobId = outboundJobId(job.messageId);
    const existing = await queue.getJob(jobId);
    if (existing) {
      const state = await existing.getState();
      if (state === "completed" || state === "failed") await existing.remove();
    }
    return queue.add(MESSAGING_OUTBOUND_JOB, job, {
      ...OUTBOUND_JOB_OPTIONS,
      jobId,
    });
  }

  async health() {
    if (!this.redis.enabled()) return { ok: false, configured: false };
    const connection = this.redis.createConnection("trixus-redis-health");
    try {
      const pong = await connection.ping();
      return { ok: pong === "PONG", configured: true };
    } finally {
      await connection.quit();
    }
  }

  getQueue() {
    if (this.stopping) throw new Error("Trixus queue is closing.");
    if (!this.redis.enabled()) throw new Error("Trixus queue is disabled.");
    if (!this.queue) {
      const connection = this.redis.createConnection("trixus-outbound-queue");
      try {
        this.queue = new Queue<MessagingOutboundJob>(MESSAGING_OUTBOUND_QUEUE, { connection });
      } catch (error) {
        connection.disconnect();
        throw error;
      }
      this.connection = connection;
    }
    return this.queue;
  }

  async onModuleDestroy() {
    this.stopping = true;
    try {
      await this.queue?.close();
    } finally {
      this.queue = null;
      // BullMQ treats supplied IORedis as shared and leaves it to its owner.
      this.connection?.disconnect();
      this.connection = null;
    }
  }
}

export function outboundJobId(messageId: string) {
  return `message-${messageId}`;
}
