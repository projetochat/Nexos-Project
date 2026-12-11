// Unit boundary stub; atomic Redis receipt is covered by the separate real transport lab.
vi.mock("../processing/bull-deferral-receipt", () => ({
  deferWithReceipt: (
    _worker: unknown,
    job: { moveToDelayed: (timestamp: number, token: string) => Promise<void>; token: string },
    timestamp: number,
  ) => job.moveToDelayed(timestamp, job.token),
}));
import { expect, it, vi } from "vitest";
import { DelayedError } from "bullmq";
import { MessagingOutboundWorker } from "./messaging-outbound.worker";
function fixture() {
  let allowed = true;
  const paused = vi.fn().mockResolvedValue(undefined);
  const prisma = { message: { findFirst: vi.fn().mockResolvedValue({ conversationId: "same" }) } };
  const outbound = { dispatchQueuedMessage: vi.fn().mockResolvedValue({ sent: true }) };
  const gate = {
    canStartWork: () => allowed,
    onBlocked: vi.fn(() => () => undefined),
    block: vi.fn(() => {
      allowed = false;
    }),
  };
  const worker = new MessagingOutboundWorker(
    {} as never,
    prisma as never,
    {} as never,
    outbound as never,
    gate,
  );
  Object.assign(worker, { worker: { pause: paused, close: vi.fn().mockResolvedValue(undefined) } });
  const job = {
    data: { tenantId: "tenant", messageId: "message" },
    token: "synthetic-token",
    attemptsMade: 0,
    opts: {},
    moveToDelayed: vi.fn().mockResolvedValue(undefined),
  };
  return {
    worker,
    prisma,
    outbound,
    paused,
    gate,
    job,
    deny: () => {
      allowed = false;
    },
  };
}
it("pauses and defers denied work before reading business data", async () => {
  const f = fixture();
  f.deny();
  await expect(f.worker["process"](f.job as never)).rejects.toBeInstanceOf(DelayedError);
  expect(f.paused).toHaveBeenCalledExactlyOnceWith(true);
  expect(f.job.moveToDelayed).toHaveBeenCalledOnce();
  expect(f.prisma.message.findFirst).not.toHaveBeenCalled();
  expect(f.outbound.dispatchQueuedMessage).not.toHaveBeenCalled();
  expect(f.paused.mock.invocationCallOrder[0]).toBeLessThan(
    f.job.moveToDelayed.mock.invocationCallOrder[0],
  );
});
it("keeps an uncertain deferral pending instead of completing or failing the job", async () => {
  const f = fixture();
  f.deny();
  f.job.moveToDelayed.mockRejectedValue(Error("lost receipt"));
  const settled = vi.fn();
  f.worker["process"](f.job as never).then(settled, settled);
  await new Promise((resolve) => setImmediate(resolve));
  expect(settled).not.toHaveBeenCalled();
  expect(f.job.moveToDelayed).toHaveBeenCalledOnce();
  expect(f.outbound.dispatchQueuedMessage).not.toHaveBeenCalled();
});
it("rechecks work that waited behind another conversation job and drains the admitted one", async () => {
  const f = fixture();
  let finish!: () => void;
  f.outbound.dispatchQueuedMessage.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = () => resolve({ sent: true });
      }),
  );
  const first = f.worker["process"](f.job as never);
  await new Promise((resolve) => setImmediate(resolve));
  const next = {
    ...f.job,
    data: { ...f.job.data, messageId: "second" },
    moveToDelayed: vi.fn().mockResolvedValue(undefined),
  };
  const second = f.worker["process"](next as never);
  const deferred = expect(second).rejects.toBeInstanceOf(DelayedError);
  await new Promise((resolve) => setImmediate(resolve));
  f.deny();
  finish();
  await first;
  await deferred;
  expect(f.outbound.dispatchQueuedMessage).toHaveBeenCalledOnce();
  expect(next.moveToDelayed).toHaveBeenCalledOnce();
  expect(f.job.moveToDelayed).not.toHaveBeenCalled();
});

it("does not move a job until the local pause has acknowledged", async () => {
  const f = fixture();
  let paused!: () => void;
  f.paused.mockImplementation(
    () =>
      new Promise<void>((r) => {
        paused = r;
      }),
  );
  f.deny();
  const work = f.worker["process"](f.job as never);
  const expected = expect(work).rejects.toBeInstanceOf(DelayedError);
  await new Promise((r) => setImmediate(r));
  expect(f.job.moveToDelayed).not.toHaveBeenCalled();
  paused();
  await expected;
});
it("keeps a failed local pause pending and closes shared admission without moving a job", async () => {
  const f = fixture();
  f.paused.mockRejectedValue(Error("synthetic pause failed"));
  f.deny();
  const settled = vi.fn();
  f.worker["process"](f.job as never).then(settled, settled);
  await new Promise((r) => setImmediate(r));
  expect(settled).not.toHaveBeenCalled();
  expect(f.gate.block).toHaveBeenCalledWith("CLOSED");
  expect(f.job.moveToDelayed).not.toHaveBeenCalled();
});
it("does not finish shutdown or disconnect while an acquired job has an unknown receipt", async () => {
  const f = fixture();
  f.deny();
  f.job.moveToDelayed.mockRejectedValue(Error("unknown"));
  const work = f.worker["process"](f.job as never);
  const disconnect = vi.fn();
  Object.assign(f.worker, {
    connection: { disconnect },
    worker: {
      pause: f.paused,
      close: () =>
        work.then(
          () => undefined,
          () => undefined,
        ),
    },
  });
  const settled = vi.fn();
  f.worker.onModuleDestroy().then(settled, settled);
  await new Promise((r) => setImmediate(r));
  expect(settled).not.toHaveBeenCalled();
  expect(disconnect).not.toHaveBeenCalled();
  expect(f.outbound.dispatchQueuedMessage).not.toHaveBeenCalled();
});

it("does not disconnect on close rejection while a deferral receipt is unknown", async () => {
  const f = fixture();
  f.deny();
  f.job.moveToDelayed.mockRejectedValue(Error("unknown"));
  f.worker["process"](f.job as never);
  const disconnect = vi.fn();
  Object.assign(f.worker, {
    connection: { disconnect },
    worker: { pause: f.paused, close: vi.fn().mockRejectedValue(Error("close failed")) },
  });
  const settled = vi.fn();
  f.worker.onModuleDestroy().then(settled, settled);
  await new Promise((r) => setImmediate(r));
  expect(settled).not.toHaveBeenCalled();
  expect(disconnect).not.toHaveBeenCalled();
});
