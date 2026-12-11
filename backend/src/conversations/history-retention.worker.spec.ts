import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HistoryRetentionWorker } from "./history-retention.worker";

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("TRIXUS_INACTIVITY_PROCESSOR_ENABLED", "true");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("history retention worker lifecycle", () => {
  it("does not restart after destruction or accept a delayed tick", async () => {
    const service = { cleanConfigured: vi.fn().mockResolvedValue(undefined) };
    const worker = new HistoryRetentionWorker(service as never);
    await worker.onModuleDestroy();
    worker.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(300000);
    expect(service.cleanConfigured).not.toHaveBeenCalled();
    await worker.onModuleDestroy();
  });

  it("registers only one timer and retains the five minute cadence", async () => {
    const service = { cleanConfigured: vi.fn().mockResolvedValue(undefined) };
    const worker = new HistoryRetentionWorker(service as never);
    worker.onApplicationBootstrap();
    worker.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(0);
    expect(service.cleanConfigured).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(300000);
    expect(service.cleanConfigured).toHaveBeenCalledTimes(2);
    await worker.onModuleDestroy();
  });

  it("waits for an admitted cycle before closing and does not overlap", async () => {
    const cycle = deferred();
    const service = { cleanConfigured: vi.fn(() => cycle.promise) };
    const worker = new HistoryRetentionWorker(service as never);
    worker.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(600000);
    expect(service.cleanConfigured).toHaveBeenCalledOnce();
    const done = vi.fn();
    const closed = worker.onModuleDestroy().then(done);
    await vi.advanceTimersByTimeAsync(600000);
    expect(done).not.toHaveBeenCalled();
    cycle.resolve();
    await closed;
    expect(done).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(300000);
    expect(service.cleanConfigured).toHaveBeenCalledOnce();
  });

  it.each([undefined, "false"])("does not schedule when disabled (%s)", async (flag) => {
    vi.stubEnv("TRIXUS_INACTIVITY_PROCESSOR_ENABLED", flag);
    const service = { cleanConfigured: vi.fn() };
    const worker = new HistoryRetentionWorker(service as never);
    worker.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(600000);
    expect(service.cleanConfigured).not.toHaveBeenCalled();
    await worker.onModuleDestroy();
  });
});
