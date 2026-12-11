import { describe, expect, it, vi } from "vitest";
import { DelayedError } from "bullmq";
import { EventEmitter } from "node:events";
import { MessagingErrorCode } from "./messaging.contracts";
import { OutboundDispatchError } from "./messaging-outbound.service";
import { MessagingOutboundWorker } from "./messaging-outbound.worker";
import { currentCorrelationId } from "../common/technical-telemetry";

describe("MessagingOutboundWorker failed listener drain", () => {
  it.each(["before-close", "during-close", "write-rejected", "close-rejected"])(
    "waits for protected failed handlers: %s",
    async (scenario) => {
      const events = new EventEmitter();
      const order: string[] = [];
      let settle!: () => void;
      const write = new Promise<void>((resolve, reject) => {
        settle = () => {
          order.push("write-settled");
          if (scenario === "write-rejected") reject(Error("synthetic write rejected"));
          else resolve();
        };
      });
      const updateMany = vi.fn(() => write);
      const worker = new MessagingOutboundWorker(
        {} as never,
        { outboxEvent: { updateMany } } as never,
        {} as never,
        {} as never,
      );
      const error = Error("synthetic final attempt");
      const job = {
        id: "job-final",
        data: { tenantId: "tenant-a", messageId: "message-a" },
        attemptsMade: 5,
        opts: { attempts: 5 },
      };
      worker["registerWorkerListeners"](events as never);
      const closeFailure = Error("synthetic close rejected");
      const close = vi.fn(async () => {
        order.push("close");
        if (scenario === "during-close") events.emit("failed", job, error);
        if (scenario === "close-rejected") throw closeFailure;
      });
      const disconnect = vi.fn(() => order.push("disconnect"));
      Object.assign(worker, { worker: { close }, connection: { disconnect } });
      if (scenario !== "during-close") events.emit("failed", job, error);
      let closed = false;
      const closing = worker.onModuleDestroy().then(
        () => {
          closed = true;
          return null;
        },
        (failure: unknown) => {
          closed = true;
          return failure;
        },
      );
      await Promise.resolve();
      await Promise.resolve();
      expect(updateMany).toHaveBeenCalledOnce();
      expect(closed).toBe(false);
      expect(disconnect).not.toHaveBeenCalled();
      settle();
      expect(await closing).toBe(scenario === "close-rejected" ? closeFailure : null);
      expect(order).toEqual(["close", "write-settled", "disconnect"]);
      expect(updateMany).toHaveBeenCalledWith({
        where: {
          tenantId: "tenant-a",
          type: "MESSAGING_OUTBOUND_REQUESTED",
          aggregateId: "message-a",
        },
        data: { status: "FAILED", lastError: "synthetic final attempt" },
      });
    },
  );
  it("does not create final-failure writes for a retryable failed event", async () => {
    const events = new EventEmitter(),
      updateMany = vi.fn();
    const worker = new MessagingOutboundWorker(
      {} as never,
      { outboxEvent: { updateMany } } as never,
      {} as never,
      {} as never,
    );
    worker["registerWorkerListeners"](events as never);
    events.emit(
      "failed",
      {
        id: "retry",
        data: { tenantId: "tenant-a", messageId: "message-a" },
        attemptsMade: 1,
        opts: { attempts: 5 },
      },
      Error("retry"),
    );
    Object.assign(worker, {
      worker: { close: vi.fn().mockResolvedValue(undefined) },
      connection: { disconnect: vi.fn() },
    });
    await worker.onModuleDestroy();
    expect(updateMany).not.toHaveBeenCalled();
  });
});

describe("MessagingOutboundWorker ordering", () => {
  it("restores the persisted trace independently for concurrent jobs, including serialized conversations", async () => {
    const seen: Array<[string, string | undefined]> = [];
    const worker = workerWith({
      conversations: { a: "same", b: "same", c: "different" },
      dispatch: async ({ messageId }: { messageId: string }) => {
        await Promise.resolve();
        seen.push([messageId, currentCorrelationId()]);
      },
    });
    await Promise.all(
      ["a", "b", "c"].map((messageId) =>
        worker["process"]({
          id: messageId,
          data: { tenantId: "tenant-a", messageId, correlationId: "trace-" + messageId },
          attemptsMade: 0,
          opts: { attempts: 5 },
        } as never),
      ),
    );
    expect(seen.sort()).toEqual([
      ["a", "trace-a"],
      ["b", "trace-b"],
      ["c", "trace-c"],
    ]);
    expect(currentCorrelationId()).toBeUndefined();
  });
  it.each([false, true])(
    "drains before releasing only its own Redis client, including close failure=%s",
    async (fail) => {
      const order: string[] = [];
      const close = vi.fn(async () => {
        order.push("drain");
        if (fail) throw Error("close failed");
      });
      const disconnect = vi.fn(() => order.push("disconnect"));
      const worker = new MessagingOutboundWorker(
        {} as never,
        {} as never,
        {} as never,
        {} as never,
      );
      Object.assign(worker, { worker: { close }, connection: { disconnect } });
      if (fail) await expect(worker.onModuleDestroy()).rejects.toThrow("close failed");
      else await worker.onModuleDestroy();
      expect(order).toEqual(["drain", "disconnect"]);
      expect(close).toHaveBeenCalledWith();
    },
  );

  it("moves paused jobs to delayed and throws BullMQ's control error even on the final attempt", async () => {
    const updateMany = vi.fn();
    const dispatchQueuedMessage = vi
      .fn()
      .mockResolvedValue({ skipped: true, status: "QUEUED", reason: "SERVICE_PAUSED" });
    const worker = new MessagingOutboundWorker(
      { get: vi.fn() } as never,
      {
        message: { findFirst: vi.fn().mockResolvedValue({ conversationId: "conversation-a" }) },
        outboxEvent: { updateMany },
      } as never,
      { enabled: vi.fn().mockReturnValue(false) } as never,
      { dispatchQueuedMessage } as never,
    );
    const moveToDelayed = vi.fn().mockResolvedValue(undefined);
    const job = {
      id: "stable-job",
      data: { tenantId: "tenant-a", messageId: "message-a" },
      attemptsMade: 4,
      opts: { attempts: 5 },
      token: "lock-token",
      moveToDelayed,
    };
    const started = Date.now();
    await expect(worker["process"](job as never)).rejects.toBeInstanceOf(DelayedError);
    expect(moveToDelayed).toHaveBeenCalledOnce();
    expect(moveToDelayed.mock.calls[0][0]).toBeGreaterThanOrEqual(started + 5000);
    expect(moveToDelayed.mock.calls[0][1]).toBe("lock-token");
    expect(updateMany).not.toHaveBeenCalled();
    expect(job.attemptsMade).toBe(4);
    expect(dispatchQueuedMessage).toHaveBeenCalledWith(
      expect.objectContaining({ finalAttempt: true }),
    );

    dispatchQueuedMessage.mockResolvedValue({ status: "SENT" });
    await expect(worker["process"](job as never)).resolves.toEqual({ status: "SENT" });
    expect(moveToDelayed).toHaveBeenCalledOnce();
  });

  it("processes jobs from the same conversation in submission order", async () => {
    const processed: string[] = [];
    const worker = workerWith({
      conversations: { a: "conversation-1", b: "conversation-1", c: "conversation-1" },
      dispatch: async ({ messageId }: { messageId: string }) => {
        processed.push(messageId);
      },
    });

    await Promise.all([processJob(worker, "a"), processJob(worker, "b"), processJob(worker, "c")]);

    expect(processed).toEqual(["a", "b", "c"]);
  });

  it("does not globally block different conversations", async () => {
    const processed: string[] = [];
    let releaseA!: () => void;
    const aMayFinish = new Promise<void>((resolve) => {
      releaseA = resolve;
    });

    const worker = workerWith({
      conversations: { a: "conversation-a", b: "conversation-b" },
      dispatch: async ({ messageId }: { messageId: string }) => {
        if (messageId === "a") {
          processed.push("a-start");
          await aMayFinish;
          processed.push("a-end");
          return;
        }
        processed.push("b");
      },
    });

    const a = processJob(worker, "a");
    await Promise.resolve();
    const b = processJob(worker, "b");
    await b;
    releaseA();
    await a;

    expect(processed).toEqual(["a-start", "b", "a-end"]);
  });

  it("returns worker rejections without leaving the lock promise unhandled", async () => {
    const unhandled: unknown[] = [];
    const listener = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", listener);
    try {
      const worker = workerWith({
        conversations: { a: "conversation-1" },
        dispatch: async () => {
          throw new OutboundDispatchError(
            MessagingErrorCode.TEMPORARY_PROVIDER_FAILURE,
            "Evolution temporary failure.",
            true,
          );
        },
      });

      await expect(processJob(worker, "a")).rejects.toMatchObject({ retryable: true });
      await new Promise((resolve) => setImmediate(resolve));

      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", listener);
    }
  });
});

function workerWith(input: {
  conversations: Record<string, string>;
  dispatch: (input: { messageId: string }) => Promise<void>;
}) {
  const prisma = {
    message: {
      findFirst: vi.fn(async ({ where }: { where: { id: string } }) => ({
        conversationId: input.conversations[where.id],
      })),
    },
  };
  const outbound = { dispatchQueuedMessage: vi.fn(input.dispatch) };
  return new MessagingOutboundWorker(
    { get: vi.fn() } as never,
    prisma as never,
    { enabled: vi.fn().mockReturnValue(false), createConnection: vi.fn() } as never,
    outbound as never,
  );
}

function processJob(worker: MessagingOutboundWorker, messageId: string) {
  return (worker as unknown as { process: (job: unknown) => Promise<unknown> }).process({
    id: `message-${messageId}`,
    data: { tenantId: "tenant-a", messageId },
    attemptsMade: 0,
    opts: { attempts: 5 },
  });
}
