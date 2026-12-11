import { Logger } from "@nestjs/common";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AiRuntimeWorker } from "./ai-runtime.worker";

function deferred() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("TRIXUS_INACTIVITY_PROCESSOR_ENABLED", "true");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("AI runtime worker controlled drain", () => {
  it("waits for the running cycle, blocks new ticks and closes idempotently", async () => {
    const cycle = deferred();
    const runtime = { runOnce: vi.fn(() => cycle.promise) };
    const worker = new AiRuntimeWorker(runtime as never);
    worker.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(5000);
    expect(runtime.runOnce).toHaveBeenCalledOnce();
    const closed = vi.fn();
    const first = worker.onModuleDestroy();
    const second = worker.onModuleDestroy();
    expect(second).toBe(first);
    void first.then(closed);
    await vi.advanceTimersByTimeAsync(15000);
    expect(closed).not.toHaveBeenCalled();
    expect(runtime.runOnce).toHaveBeenCalledOnce();
    cycle.resolve();
    await first;
    expect(closed).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(10000);
    worker.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(5000);
    expect(runtime.runOnce).toHaveBeenCalledOnce();
  });

  it("keeps the five second cadence and never overlaps cycles", async () => {
    const cycle = deferred();
    const runtime = {
      runOnce: vi.fn().mockReturnValueOnce(cycle.promise).mockResolvedValue(undefined),
    };
    const worker = new AiRuntimeWorker(runtime as never);
    worker.onApplicationBootstrap();
    worker.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(4999);
    expect(runtime.runOnce).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(runtime.runOnce).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(15000);
    expect(runtime.runOnce).toHaveBeenCalledOnce();
    cycle.resolve();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(5000);
    expect(runtime.runOnce).toHaveBeenCalledTimes(2);
    await worker.onModuleDestroy();
  });

  it("drains a rejected cycle and logs only a fixed safe error", async () => {
    const log = vi.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
    const cycle = deferred();
    const runtime = { runOnce: vi.fn(() => cycle.promise) };
    const worker = new AiRuntimeWorker(runtime as never);
    worker.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(5000);
    const closing = worker.onModuleDestroy();
    const done = vi.fn();
    void closing.then(done);
    await vi.advanceTimersByTimeAsync(5000);
    expect(done).not.toHaveBeenCalled();
    cycle.reject(Error("private token customer message"));
    await closing;
    expect(done).toHaveBeenCalledOnce();
    expect(log).toHaveBeenCalledExactlyOnceWith("AI_RUNTIME_CYCLE_FAILED");
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/private|token|customer/);
    await vi.advanceTimersByTimeAsync(10000);
    expect(runtime.runOnce).toHaveBeenCalledOnce();
  });

  it("clears failed state so a later cycle can run", async () => {
    const log = vi.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
    const runtime = {
      runOnce: vi.fn().mockRejectedValueOnce(Error("synthetic")).mockResolvedValue(undefined),
    };
    const worker = new AiRuntimeWorker(runtime as never);
    worker.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(10000);
    expect(runtime.runOnce).toHaveBeenCalledTimes(2);
    expect(log).toHaveBeenCalledExactlyOnceWith("AI_RUNTIME_CYCLE_FAILED");
    await worker.onModuleDestroy();
  });

  it("handles a synchronous service throw without overlapping or exposing it", async () => {
    const log = vi.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
    const runtime = {
      runOnce: vi
        .fn()
        .mockImplementationOnce(() => {
          throw Error("private");
        })
        .mockResolvedValue(undefined),
    };
    const worker = new AiRuntimeWorker(runtime as never);
    worker.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(10000);
    expect(runtime.runOnce).toHaveBeenCalledTimes(2);
    expect(log).toHaveBeenCalledExactlyOnceWith("AI_RUNTIME_CYCLE_FAILED");
    await worker.onModuleDestroy();
  });

  it.each([undefined, "false", "1"])("does not start when the flag is %s", async (flag) => {
    vi.stubEnv("TRIXUS_INACTIVITY_PROCESSOR_ENABLED", flag);
    const runtime = { runOnce: vi.fn() };
    const worker = new AiRuntimeWorker(runtime as never);
    worker.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(15000);
    expect(runtime.runOnce).not.toHaveBeenCalled();
    await worker.onModuleDestroy();
  });

  it("does not start a queued tick when shutdown wins before its service invocation", async () => {
    const runtime = { runOnce: vi.fn() };
    const worker = new AiRuntimeWorker(runtime as never);
    worker.onApplicationBootstrap();
    vi.advanceTimersByTime(5000);
    await worker.onModuleDestroy();
    expect(runtime.runOnce).not.toHaveBeenCalled();
  });
});
