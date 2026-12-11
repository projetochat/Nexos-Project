import { beforeEach, expect, it, vi } from "vitest";
import { OwnershipAdmission } from "../processing/ownership-admission";
const state = vi.hoisted(() => ({
  created: vi.fn(),
  run: vi.fn(),
  pause: vi.fn(),
  close: vi.fn(),
}));
vi.mock("bullmq", async (original) => {
  const actual = await original<typeof import("bullmq")>();
  const { EventEmitter } = await import("node:events");
  return {
    ...actual,
    Worker: class extends EventEmitter {
      constructor(...args: unknown[]) {
        super();
        state.created(...args);
      }
      run() {
        return state.run();
      }
      pause(...args: unknown[]) {
        return state.pause(...args);
      }
      close() {
        return state.close();
      }
    },
  };
});
import { MessagingOutboundWorker } from "./messaging-outbound.worker";
let finish!: () => void;
let fail!: (error: Error) => void;
beforeEach(() => {
  vi.clearAllMocks();
  const running = new Promise<void>((resolve, reject) => {
    finish = resolve;
    fail = reject;
  });
  state.run.mockReturnValue(running);
  state.pause.mockResolvedValue(undefined);
  state.close.mockImplementation(async () => finish());
});
function fixture(acquired = true) {
  let now = 0;
  const gate = new OwnershipAdmission(() => now, 5000, 1000);
  if (acquired) gate.confirm(gate.beginAcquisition());
  const disconnect = vi.fn();
  const redis = { enabled: () => true, createConnection: vi.fn(() => ({ disconnect })) };
  const worker = new MessagingOutboundWorker(
    { get: () => undefined } as never,
    {} as never,
    redis as never,
    {} as never,
    gate,
  );
  return {
    worker,
    gate,
    redis,
    disconnect,
    expire: () => {
      now = 4000;
      gate.canStartWork();
    },
  };
}
it("does not create a consumer while ownership is not acquired", () => {
  const f = fixture(false);
  f.worker.onApplicationBootstrap();
  expect(f.redis.createConnection).not.toHaveBeenCalled();
  expect(state.created).not.toHaveBeenCalled();
});
it("registers the blocker before starting the consumer and pauses immediately on expiry", async () => {
  const f = fixture();
  const subscribe = vi.spyOn(f.gate, "onBlocked");
  f.worker.onApplicationBootstrap();
  expect(state.created.mock.calls[0][2]).toEqual(expect.objectContaining({ autorun: false }));
  expect(subscribe.mock.invocationCallOrder[0]).toBeLessThan(state.run.mock.invocationCallOrder[0]);
  f.expire();
  expect(state.pause).toHaveBeenCalledExactlyOnceWith(true);
  await f.worker.onModuleDestroy();
  expect(f.disconnect).toHaveBeenCalledOnce();
});
it("closes shared admission when the consumer run fails", async () => {
  const f = fixture();
  f.worker.onApplicationBootstrap();
  fail(Error("synthetic run failure"));
  await new Promise((r) => setImmediate(r));
  expect(f.gate.canStartWork()).toBe(false);
  expect(f.gate.blockReason).toBe("CLOSED");
  expect(state.pause).toHaveBeenCalledWith(true);
  await f.worker.onModuleDestroy();
});
