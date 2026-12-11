import { deferWithReceipt } from "../processing/bull-deferral-receipt";
import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
  Optional,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { DelayedError, Job, MetricsTime, UnrecoverableError, Worker } from "bullmq";
import type { ProcessorAdmission } from "../processing/ownership-admission";
import { DeferralReceiptCoordinator } from "../processing/deferral-receipt";
import { OutboxEventStatus } from "../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
import {
  correlationMetadata,
  processingLogMetadata,
  withCorrelation,
} from "../common/technical-telemetry";
import {
  MESSAGING_OUTBOUND_QUEUE,
  MessagingOutboundJob,
  OUTBOX_MESSAGING_OUTBOUND_REQUESTED,
  OUTBOUND_JOB_OPTIONS,
  RedisConnectionFactory,
} from "../queue/messaging-outbound.queue";
import { MessagingOutboundService, OutboundDispatchError } from "./messaging-outbound.service";

export type OutboundAdmission = ProcessorAdmission;

@Injectable()
export class MessagingOutboundWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(MessagingOutboundWorker.name);
  private stopping = false;
  private unsubscribeAdmission?: () => void;
  private pauseTask?: Promise<void>;
  private workerRun?: Promise<void>;
  private readonly activeJobs = new Set<Promise<unknown>>();
  private readonly locks = new Map<string, Promise<unknown>>();
  private readonly failedHandlers = new Set<Promise<void>>();
  private worker: Worker<MessagingOutboundJob> | null = null;
  private connection: ReturnType<RedisConnectionFactory["createConnection"]> | null = null;

  constructor(
    @Inject(ConfigService)
    private readonly config: ConfigService,
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
    @Inject(RedisConnectionFactory)
    private readonly redis: RedisConnectionFactory,
    @Inject(MessagingOutboundService)
    private readonly outbound: MessagingOutboundService,
    @Optional() private readonly ownershipAdmission?: OutboundAdmission,
  ) {}

  private admitted() {
    if (this.stopping) return false;
    try {
      return this.ownershipAdmission ? this.ownershipAdmission.canStartWork() === true : true;
    } catch {
      return false;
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
      this.safeLog("error", { event: "messaging.outbound.local_pause.failed" });
      this.ownershipAdmission?.block("CLOSED");
      // Failure is not an acknowledged pause: keep handler/drain pending for recovery.
      return new Promise<void>(() => undefined);
    });
  }

  private async deferBeforeDomain(job: Job<MessagingOutboundJob>): Promise<never> {
    this.blockAdmission();
    await this.pauseTask;
    const receipt = new DeferralReceiptCoordinator(async () => {
      try {
        if (!job.token) throw new Error("HELD_JOB_TOKEN_REQUIRED");
        // Keep the existing outbound SERVICE_PAUSED delay; no new retry policy.
        if (!this.worker) throw new Error("HELD_WORKER_REQUIRED");
        await deferWithReceipt(this.worker, job, Date.now() + 5000);
      } catch (error) {
        this.safeLog("error", { event: "messaging.outbound.deferral.receipt_unknown" });
        throw error;
      }
    });
    // Unknown/hung transport stays pending. No inference from Missing lock or delayed state.
    await receipt.start();
    throw new DelayedError();
  }

  onApplicationBootstrap() {
    if (this.worker || !this.admitted()) return;
    if (!this.redis.enabled()) return;
    if (this.config.get<string>("TRIXUS_QUEUE_WORKER_ENABLED") === "false") return;

    const connection = this.redis.createConnection("trixus-outbound-worker", { blocking: true });
    try {
      this.worker = new Worker<MessagingOutboundJob>(
        MESSAGING_OUTBOUND_QUEUE,
        (job) => this.process(job),
        {
          connection,
          autorun: !this.ownershipAdmission,
          concurrency: this.concurrency(),
          metrics: { maxDataPoints: MetricsTime.ONE_WEEK * 2 },
        },
      );

      this.connection = connection;
    } catch (error) {
      connection.disconnect();
      throw error;
    }
    this.registerWorkerListeners(this.worker);
    if (this.ownershipAdmission) {
      this.unsubscribeAdmission = this.ownershipAdmission.onBlocked(() => this.blockAdmission());
      if (!this.admitted()) {
        this.blockAdmission();
        return;
      }
      this.workerRun = this.worker.run().catch(() => {
        this.safeLog("error", { event: "messaging.outbound.worker_run.failed" });
        this.ownershipAdmission?.block("CLOSED");
        this.blockAdmission();
      });
    }
  }

  async onModuleDestroy() {
    this.stopping = true;
    this.unsubscribeAdmission?.();
    if (this.ownershipAdmission) this.blockAdmission();
    try {
      await this.worker?.close();
    } finally {
      // A rejected close is not proof that handlers or transport receipts drained.
      await Promise.all([this.pauseTask, this.workerRun]);
      while (this.activeJobs.size) await Promise.allSettled([...this.activeJobs]);
      this.worker = null;
      try {
        // BullMQ does not await asynchronous event listeners when closing its jobs.
        while (this.failedHandlers.size) await Promise.allSettled([...this.failedHandlers]);
      } finally {
        // Drain first; never force-close an active job or another consumer's client.
        this.connection?.disconnect();
        this.connection = null;
      }
    }
  }

  private process(job: Job<MessagingOutboundJob>) {
    const task = withCorrelation(job.data.correlationId, () => this.processWithCorrelation(job));
    this.activeJobs.add(task);
    const settled = () => {
      this.activeJobs.delete(task);
    };
    void task.then(settled, settled);
    return task;
  }
  private async processWithCorrelation(job: Job<MessagingOutboundJob>) {
    if (this.ownershipAdmission && !this.admitted()) return this.deferBeforeDomain(job);
    const message = await this.prisma.message.findFirst({
      where: { id: job.data.messageId, tenantId: job.data.tenantId },
      select: { conversationId: true },
    });
    if (!message) {
      throw new UnrecoverableError("Message not found for outbound job.");
    }

    const finalAttempt = job.attemptsMade + 1 >= Number(job.opts.attempts ?? 1);
    this.safeLog("log", {
      event: "messaging.outbound.started",
      jobId: job.id,
      tenantId: job.data.tenantId,
      messageId: job.data.messageId,
      conversationId: message.conversationId,
      attempt: job.attemptsMade + 1,
      maxAttempts: job.opts.attempts,
    });
    return await this.withConversationLock(message.conversationId, async () => {
      if (this.ownershipAdmission && !this.admitted()) return this.deferBeforeDomain(job);
      try {
        const result = await this.outbound.dispatchQueuedMessage({
          tenantId: job.data.tenantId,
          messageId: job.data.messageId,
          attempt: job.attemptsMade + 1,
          finalAttempt,
        });
        if (result && "reason" in result && result.reason === "SERVICE_PAUSED") {
          await job.moveToDelayed(Date.now() + 5000, job.token);
          throw new DelayedError();
        }
        return result;
      } catch (error) {
        if (error instanceof OutboundDispatchError && !error.retryable) {
          await this.markOutboxFinalFailure(job, error).catch((handlerError) => {
            this.safeLog("error", {
              event: "messaging.outbound.worker_final_failure_mark_failed",
              ...correlationMetadata(job.data.correlationId),
              jobId: job.id,
              tenantId: job.data.tenantId,
              messageId: job.data.messageId,
              error: sanitizeError(handlerError),
            });
          });
          throw new UnrecoverableError(error.message);
        }
        throw error;
      }
    });
  }

  private withConversationLock<T>(conversationId: string, action: () => Promise<T>) {
    const previous = this.locks.get(conversationId) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(action);
    const tracked = next.finally(() => this.release(conversationId, tracked));
    this.locks.set(conversationId, tracked);
    return tracked;
  }

  private release(conversationId: string, promise: Promise<unknown>) {
    if (this.locks.get(conversationId) === promise) this.locks.delete(conversationId);
  }

  private concurrency() {
    const value = Number(this.config.get<string>("TRIXUS_OUTBOUND_WORKER_CONCURRENCY") ?? 5);
    return Number.isFinite(value) && value > 0 ? value : 5;
  }

  private registerWorkerListeners(worker: Worker<MessagingOutboundJob>) {
    worker.on("active", (job) => {
      this.safeLog("log", {
        event: "messaging.outbound.worker_active",
        ...correlationMetadata(job.data.correlationId),
        jobId: job.id,
        tenantId: job.data.tenantId,
        messageId: job.data.messageId,
        attempt: job.attemptsMade + 1,
      });
    });
    worker.on("completed", (job, result) => {
      this.safeLog("log", {
        event: "messaging.outbound.worker_completed",
        ...correlationMetadata(job.data.correlationId),
        jobId: job.id,
        tenantId: job.data.tenantId,
        messageId: job.data.messageId,
        attempt: job.attemptsMade,
        result,
      });
    });
    worker.on("failed", (job, error) => {
      const handler = this.handleFailedJob(job ?? null, error).catch((handlerError) => {
        this.safeLog("error", {
          event: "messaging.outbound.worker_failed_listener_error",
          ...correlationMetadata(job?.data.correlationId),
          jobId: job?.id,
          tenantId: job?.data.tenantId,
          messageId: job?.data.messageId,
          error: sanitizeError(handlerError),
        });
      });
      this.failedHandlers.add(handler);
      void handler.then(() => this.failedHandlers.delete(handler));
    });
    worker.on("error", (error) => {
      this.safeLog("warn", {
        event: "messaging.outbound.worker_error",
        result: "error",
        error: sanitizeError(error),
      });
    });
    worker.on("stalled", (jobId) => {
      this.safeLog("warn", {
        event: "messaging.outbound.worker_stalled",
        jobId,
        result: "stalled",
      });
    });
    worker.on("progress", (job, progress) => {
      this.safeLog("log", {
        event: "messaging.outbound.worker_progress",
        ...correlationMetadata(job.data.correlationId),
        jobId: job.id,
        tenantId: job.data.tenantId,
        messageId: job.data.messageId,
        progress,
      });
    });
    worker.on("closing", () => {
      this.safeLog("log", { event: "messaging.outbound.worker_closing" });
    });
    worker.on("closed", () => {
      this.safeLog("log", { event: "messaging.outbound.worker_closed" });
    });
  }

  private async handleFailedJob(job: Job<MessagingOutboundJob> | null, error: Error) {
    const attemptsMade = job?.attemptsMade ?? 0;
    const maxAttempts = Number(job?.opts.attempts ?? OUTBOUND_JOB_OPTIONS.attempts ?? 1);
    const retryScheduled =
      !!job && attemptsMade < maxAttempts && !(error instanceof UnrecoverableError);
    this.safeLog("warn", {
      event: retryScheduled
        ? "messaging.outbound.retry_scheduled"
        : "messaging.outbound.worker_failed",
      ...correlationMetadata(job?.data.correlationId),
      jobId: job?.id,
      tenantId: job?.data.tenantId,
      messageId: job?.data.messageId,
      attempt: attemptsMade,
      maxAttempts,
      retryable: retryScheduled,
      error: sanitizeError(error),
    });
    if (!retryScheduled && job) await this.markOutboxFinalFailure(job, error);
  }

  private async markOutboxFinalFailure(job: Job<MessagingOutboundJob>, error: Error) {
    await this.prisma.outboxEvent.updateMany({
      where: {
        tenantId: job.data.tenantId,
        type: OUTBOX_MESSAGING_OUTBOUND_REQUESTED,
        aggregateId: job.data.messageId,
      },
      data: {
        status: OutboxEventStatus.FAILED,
        lastError: sanitizeError(error),
      },
    });
  }

  private safeLog(level: "log" | "warn" | "error", payload: Record<string, unknown>) {
    try {
      this.logger[level](processingLogMetadata(payload));
    } catch {
      // Worker listeners must never propagate logging failures to the process.
    }
  }
}

export const OUTBOUND_WORKER_ATTEMPTS = OUTBOUND_JOB_OPTIONS.attempts;

function sanitizeError(error: unknown) {
  if (error instanceof Error) return error.message.slice(0, 500);
  return "Messaging outbound worker error.";
}
