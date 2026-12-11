import { afterEach, describe, expect, it, vi } from "vitest";
import { TasksWorker } from "./tasks.worker";

const compose = (admission?: () => boolean) => {
  const tasks = { workerEnabled: vi.fn(() => true) };
  const worker = new TasksWorker(tasks as never, {} as never, {} as never, admission);
  const run = vi
    .spyOn(worker, "runOnce")
    .mockResolvedValue({ disabled: false, prepared: 0, delivered: 0 });
  return { worker, run };
};
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("TasksWorker round admission", () => {
  it.each([
    () => false,
    () => {
      throw Error("synthetic lease read failure");
    },
  ])("does not start the bootstrap round when denied", async (gate) => {
    vi.useFakeTimers();
    const { worker, run } = compose(gate);
    worker.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(60000);
    expect(run).not.toHaveBeenCalled();
    await worker.onModuleDestroy();
  });
  it("keeps standalone legacy callers enabled without a callback", async () => {
    vi.useFakeTimers();
    const { worker, run } = compose();
    worker.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledOnce();
    await worker.onModuleDestroy();
  });
  it("rechecks the live gate for later rounds without changing the 30 second cadence", async () => {
    vi.useFakeTimers();
    let allowed = true;
    const { worker, run } = compose(() => allowed);
    worker.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledOnce();
    allowed = false;
    await vi.advanceTimersByTimeAsync(60000);
    expect(run).toHaveBeenCalledOnce();
    allowed = true;
    await vi.advanceTimersByTimeAsync(29999);
    expect(run).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(2);
    await worker.onModuleDestroy();
  });
  it("drains an admitted round, deduplicates ticks and prevents new rounds during shutdown", async () => {
    vi.useFakeTimers();
    let allowed = true;
    let finish!: () => void;
    const { worker, run } = compose(() => allowed);
    run.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => resolve({ disabled: false, prepared: 0, delivered: 0 });
        }),
    );
    worker.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(60000);
    expect(run).toHaveBeenCalledOnce();
    allowed = false;
    let closed = false;
    const closing = worker.onModuleDestroy().then(() => {
      closed = true;
    });
    await Promise.resolve();
    expect(closed).toBe(false);
    finish();
    await closing;
    allowed = true;
    await vi.advanceTimersByTimeAsync(60000);
    expect(run).toHaveBeenCalledOnce();
  });
});
