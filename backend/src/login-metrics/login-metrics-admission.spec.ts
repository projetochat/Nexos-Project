import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("./index", () => ({
  loginMetricSettings: vi.fn(() => ({})),
  dispatchLoginMetrics: vi.fn(),
}));
import { dispatchLoginMetrics } from "./index";
import { LoginMetricsDispatcher } from "./login-metrics.dispatcher";
beforeEach(() =>
  vi
    .mocked(dispatchLoginMetrics)
    .mockReset()
    .mockResolvedValue({} as never),
);
afterEach(() => vi.useRealTimers());
it.each([false, "throw"])("does not initialize timers or export when gate is %s", async (state) => {
  vi.useFakeTimers();
  const worker = new LoginMetricsDispatcher({} as never, {} as never, () => {
    if (state === "throw") throw Error("denied");
    return false;
  });
  worker.onModuleInit();
  await vi.advanceTimersByTimeAsync(180000);
  expect(dispatchLoginMetrics).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
  await worker.onModuleDestroy();
});
it("preserves legacy operation without callback", async () => {
  vi.useFakeTimers();
  const worker = new LoginMetricsDispatcher({} as never, {} as never);
  worker.onModuleInit();
  await vi.advanceTimersByTimeAsync(60000);
  expect(dispatchLoginMetrics).toHaveBeenCalledTimes(2);
  await worker.onModuleDestroy();
});
it("denies later exports but drains an already admitted export", async () => {
  vi.useFakeTimers();
  let allowed = true;
  let release!: (v: never) => void;
  vi.mocked(dispatchLoginMetrics).mockImplementationOnce(
    () =>
      new Promise((r) => {
        release = r;
      }),
  );
  const worker = new LoginMetricsDispatcher({} as never, {} as never, () => allowed);
  worker.onModuleInit();
  allowed = false;
  await vi.advanceTimersByTimeAsync(120000);
  expect(dispatchLoginMetrics).toHaveBeenCalledOnce();
  const done = vi.fn();
  const close = worker.onModuleDestroy().then(done);
  await Promise.resolve();
  expect(done).not.toHaveBeenCalled();
  release({} as never);
  await close;
  expect(done).toHaveBeenCalledOnce();
});
it("denies a later round after the previous export completed", async () => {
  vi.useFakeTimers();
  let allowed = true;
  const worker = new LoginMetricsDispatcher({} as never, {} as never, () => allowed);
  worker.onModuleInit();
  await vi.advanceTimersByTimeAsync(0);
  allowed = false;
  await vi.advanceTimersByTimeAsync(180000);
  expect(dispatchLoginMetrics).toHaveBeenCalledOnce();
  await worker.onModuleDestroy();
});
