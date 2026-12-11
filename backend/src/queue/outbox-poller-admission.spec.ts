import { afterEach, expect, it, vi } from "vitest";
import { OutboxPollerService } from "./outbox-poller.service";
afterEach(() => vi.useRealTimers());
it.each([
  () => false,
  () => {
    throw Error("synthetic gate");
  },
])("does not create a timer or poll without admission", (gate) => {
  const timer = vi.spyOn(global, "setInterval");
  const dispatchPending = vi.fn();
  const worker = new OutboxPollerService(
    { get: () => undefined } as never,
    { enabled: () => true } as never,
    { dispatchPending } as never,
    gate,
  );
  worker.onApplicationBootstrap();
  expect(timer).not.toHaveBeenCalled();
  expect(dispatchPending).not.toHaveBeenCalled();
  timer.mockRestore();
});
it("drains the admitted round and does not begin another after the gate closes", async () => {
  let allowed = true;
  let finish!: () => void;
  const dispatchPending = vi.fn(
    () =>
      new Promise<void>((r) => {
        finish = r;
      }),
  );
  const worker = new OutboxPollerService(
    { get: () => undefined } as never,
    { enabled: () => true } as never,
    { dispatchPending } as never,
    () => allowed,
  );
  const first = worker["tick"]();
  allowed = false;
  const closed = vi.fn();
  const closing = worker.onModuleDestroy().then(closed);
  await Promise.resolve();
  expect(closed).not.toHaveBeenCalled();
  finish();
  await first;
  await closing;
  await worker["tick"]();
  expect(dispatchPending).toHaveBeenCalledOnce();
});
it("keeps the existing one-second interval and starts only one timer", async () => {
  vi.useFakeTimers();
  const timer = vi.spyOn(global, "setInterval");
  const dispatchPending = vi.fn().mockResolvedValue(undefined);
  const worker = new OutboxPollerService(
    { get: () => undefined } as never,
    { enabled: () => true } as never,
    { dispatchPending } as never,
    () => true,
  );
  worker.onApplicationBootstrap();
  worker.onApplicationBootstrap();
  expect(timer).toHaveBeenCalledTimes(1);
  expect(timer).toHaveBeenCalledWith(expect.any(Function), 1000);
  await worker.onModuleDestroy();
  timer.mockRestore();
});
