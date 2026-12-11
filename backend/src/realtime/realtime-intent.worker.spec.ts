import { it, expect, vi, afterEach } from "vitest";
import { RealtimeIntentWorker } from "./realtime-intent.worker";
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});
it("drains an admitted realtime attempt before aborting or admitting another poll", async () => {
  vi.useFakeTimers();
  vi.stubEnv("TRIXUS_REALTIME_INTENT_PROCESSOR_ENABLED", "true");
  let release!: () => void;
  const admitted = new Promise<void>((resolve) => {
    release = resolve;
  });
  const dispatcher = { processPending: vi.fn().mockReturnValue(admitted) };
  const worker = new RealtimeIntentWorker(dispatcher as never);
  worker.onApplicationBootstrap();
  const signal = dispatcher.processPending.mock.calls[0][1] as AbortSignal;
  let stopped = false;
  const closing = worker.onModuleDestroy().then(() => {
    stopped = true;
  });
  await vi.advanceTimersByTimeAsync(2000);
  expect(stopped).toBe(false);
  expect(signal.aborted).toBe(false);
  expect(dispatcher.processPending).toHaveBeenCalledOnce();
  release();
  await closing;
  expect(stopped).toBe(true);
  expect(signal.aborted).toBe(true);
});

it.each([false, "throw"])("denies new realtime rounds before bootstrap when %s", async (state) => {
  vi.useFakeTimers();
  vi.stubEnv("TRIXUS_REALTIME_INTENT_PROCESSOR_ENABLED", "true");
  const dispatcher = { processPending: vi.fn().mockResolvedValue(undefined) };
  const worker = new RealtimeIntentWorker(dispatcher as never, () => {
    if (state === "throw") throw Error("denied");
    return false;
  });
  worker.onApplicationBootstrap();
  await vi.advanceTimersByTimeAsync(3000);
  expect(dispatcher.processPending).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
  await worker.onModuleDestroy();
});
it("denies subsequent rounds after loss while draining an admitted attempt", async () => {
  vi.useFakeTimers();
  vi.stubEnv("TRIXUS_REALTIME_INTENT_PROCESSOR_ENABLED", "true");
  let allowed = true;
  let release!: () => void;
  const pending = new Promise<void>((r) => {
    release = r;
  });
  const dispatcher = {
    processPending: vi.fn().mockReturnValueOnce(pending).mockResolvedValue(undefined),
  };
  const worker = new RealtimeIntentWorker(dispatcher as never, () => allowed);
  worker.onApplicationBootstrap();
  allowed = false;
  const signal = dispatcher.processPending.mock.calls[0][1] as AbortSignal;
  await vi.advanceTimersByTimeAsync(2000);
  expect(signal.aborted).toBe(false);
  release();
  await vi.advanceTimersByTimeAsync(2000);
  expect(dispatcher.processPending).toHaveBeenCalledOnce();
  await worker.onModuleDestroy();
  expect(signal.aborted).toBe(true);
});

it("passes live per-item admission without aborting an active HTTP attempt", async () => {
  vi.useFakeTimers();
  vi.stubEnv("TRIXUS_REALTIME_INTENT_PROCESSOR_ENABLED", "true");
  let allowed = true;
  const dispatcher = { processPending: vi.fn().mockResolvedValue(undefined) };
  const worker = new RealtimeIntentWorker(dispatcher as never, () => allowed);
  worker.onApplicationBootstrap();
  const gate = dispatcher.processPending.mock.calls[0][2] as () => boolean;
  const signal = dispatcher.processPending.mock.calls[0][1] as AbortSignal;
  expect(gate()).toBe(true);
  allowed = false;
  expect(gate()).toBe(false);
  expect(signal.aborted).toBe(false);
  allowed = true;
  expect(gate()).toBe(true);
  await worker.onModuleDestroy();
  expect(gate()).toBe(false);
});
