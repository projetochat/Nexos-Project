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
