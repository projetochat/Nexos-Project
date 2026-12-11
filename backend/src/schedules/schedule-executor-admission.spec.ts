import { afterEach, expect, it, vi } from "vitest";
import { ScheduleExecutorService } from "./schedule-executor.service";
afterEach(() => vi.useRealTimers());
function fixture(gate?: () => boolean) {
  const worker = new ScheduleExecutorService(
    {} as never,
    {} as never,
    {} as never,
    { get: vi.fn() } as never,
    gate,
  );
  const runOnce = vi
    .spyOn(worker, "runOnce")
    .mockResolvedValue({ scanned: 0, completed: 0, failed: 0 } as never);
  return { worker, runOnce };
}
it.each([false, "throw"])("denies new scheduled rounds before bootstrap when %s", async (state) => {
  vi.useFakeTimers();
  const f = fixture(() => {
    if (state === "throw") throw Error("denied");
    return false;
  });
  f.worker.onApplicationBootstrap();
  await vi.advanceTimersByTimeAsync(120000);
  expect(f.runOnce).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
  await f.worker.onModuleDestroy();
});
it("preserves legacy scheduler when no callback supplied", async () => {
  vi.useFakeTimers();
  const f = fixture();
  f.worker.onApplicationBootstrap();
  await vi.advanceTimersByTimeAsync(0);
  expect(f.runOnce).toHaveBeenCalledOnce();
  await f.worker.onModuleDestroy();
});
it("denies later rounds while allowing pending runOnce to drain", async () => {
  vi.useFakeTimers();
  let allowed = true;
  let release!: (v: never) => void;
  const f = fixture(() => allowed);
  f.runOnce.mockImplementationOnce(
    () =>
      new Promise((r) => {
        release = r;
      }),
  );
  f.worker.onApplicationBootstrap();
  allowed = false;
  await vi.advanceTimersByTimeAsync(120000);
  expect(f.runOnce).toHaveBeenCalledOnce();
  const done = vi.fn();
  const closing = f.worker.onModuleDestroy().then(done);
  await Promise.resolve();
  expect(done).not.toHaveBeenCalled();
  release({} as never);
  await closing;
  expect(done).toHaveBeenCalledOnce();
});
it("denies later timer ticks after completed admitted round", async () => {
  vi.useFakeTimers();
  let allowed = true;
  const f = fixture(() => allowed);
  f.worker.onApplicationBootstrap();
  await vi.advanceTimersByTimeAsync(0);
  allowed = false;
  await vi.advanceTimersByTimeAsync(120000);
  expect(f.runOnce).toHaveBeenCalledOnce();
  await f.worker.onModuleDestroy();
});
