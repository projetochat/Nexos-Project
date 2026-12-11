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
import { CampaignDispatchWorker } from "./campaign-dispatch.worker";
function fixture() {
  let allowed = true;
  const pause = vi.fn().mockResolvedValue(undefined);
  const gate = {
    canStartWork: () => allowed,
    onBlocked: vi.fn(() => () => undefined),
    block: vi.fn(() => {
      allowed = false;
    }),
  };
  const campaigns = {
    prepareDispatch: vi.fn().mockResolvedValue({ prepared: true }),
    recoverStaleRecipients: vi.fn().mockResolvedValue(undefined),
    reconcileScheduledCampaigns: vi.fn().mockResolvedValue(undefined),
  };
  const redis = {
    enabled: () => true,
    createConnection: vi.fn(() => {
      throw Error("unexpected consumer");
    }),
  };
  const worker = new CampaignDispatchWorker(
    { get: () => undefined } as never,
    redis as never,
    {} as never,
    campaigns as never,
    gate,
  );
  const job = {
    data: { kind: "campaign.prepare", tenantId: "tenant", campaignId: "campaign" },
    token: "synthetic",
    opts: {},
    attemptsMade: 0,
    moveToDelayed: vi.fn().mockResolvedValue(undefined),
  };
  Object.assign(worker, { worker: { pause, close: vi.fn().mockResolvedValue(undefined) } });
  return {
    worker,
    gate,
    campaigns,
    redis,
    pause,
    job,
    deny: () => {
      allowed = false;
    },
  };
}
it("does not run recovery or create a consumer without ownership", async () => {
  const f = fixture();
  Object.assign(f.worker, { worker: null });
  f.deny();
  await f.worker.onModuleInit();
  expect(f.campaigns.recoverStaleRecipients).not.toHaveBeenCalled();
  expect(f.redis.createConnection).not.toHaveBeenCalled();
});
it("pauses and defers before a denied business operation", async () => {
  const f = fixture();
  f.deny();
  await expect(f.worker["handle"](f.job as never)).rejects.toBeInstanceOf(DelayedError);
  expect(f.pause).toHaveBeenCalledWith(true);
  expect(f.job.moveToDelayed).toHaveBeenCalledOnce();
  expect(f.campaigns.prepareDispatch).not.toHaveBeenCalled();
});
it("does not finish or disconnect on uncertain receipt even when close rejects", async () => {
  const f = fixture();
  f.deny();
  f.job.moveToDelayed.mockRejectedValue(Error("unknown"));
  f.worker["handle"](f.job as never);
  const disconnect = vi.fn();
  Object.assign(f.worker, {
    connection: { disconnect },
    worker: { pause: f.pause, close: vi.fn().mockRejectedValue(Error("close failed")) },
  });
  const settled = vi.fn();
  f.worker.onModuleDestroy().then(settled, settled);
  await new Promise((r) => setImmediate(r));
  expect(settled).not.toHaveBeenCalled();
  expect(disconnect).not.toHaveBeenCalled();
  expect(f.campaigns.prepareDispatch).not.toHaveBeenCalled();
});
it("drains the already admitted operation after ownership ends", async () => {
  const f = fixture();
  let finish!: (value: { prepared: boolean }) => void;
  f.campaigns.prepareDispatch.mockImplementationOnce(
    () =>
      new Promise<{ prepared: boolean }>((r) => {
        finish = r;
      }),
  );
  const work = f.worker["handle"](f.job as never);
  f.deny();
  finish({ prepared: true });
  await expect(work).resolves.toEqual({ prepared: true });
  expect(f.job.moveToDelayed).not.toHaveBeenCalled();
});

it("does not convert a failed pause into acknowledged deferral", async () => {
  const f = fixture();
  f.deny();
  f.pause.mockRejectedValue(Error("pause failed"));
  const settled = vi.fn();
  f.worker["handle"](f.job as never).then(settled, settled);
  await new Promise((r) => setImmediate(r));
  expect(settled).not.toHaveBeenCalled();
  expect(f.gate.block).toHaveBeenCalledWith("CLOSED");
  expect(f.job.moveToDelayed).not.toHaveBeenCalled();
});
it("waits for local pause before moving the denied job", async () => {
  const f = fixture();
  f.deny();
  let release!: () => void;
  f.pause.mockImplementation(
    () =>
      new Promise<void>((r) => {
        release = r;
      }),
  );
  const work = f.worker["handle"](f.job as never);
  const expected = expect(work).rejects.toBeInstanceOf(DelayedError);
  await new Promise((r) => setImmediate(r));
  expect(f.job.moveToDelayed).not.toHaveBeenCalled();
  release();
  await expected;
});
it("still drains admitted jobs when bootstrap rejects during shutdown", async () => {
  const f = fixture();
  let release!: (value: { prepared: boolean }) => void;
  f.campaigns.prepareDispatch.mockImplementationOnce(
    () =>
      new Promise<{ prepared: boolean }>((r) => {
        release = r;
      }),
  );
  const work = f.worker["handle"](f.job as never);
  const disconnect = vi.fn();
  const bootstrap = Promise.reject(Error("bootstrap failed"));
  bootstrap.catch(() => undefined);
  Object.assign(f.worker, { bootstrap, connection: { disconnect } });
  const settled = vi.fn();
  const closed = f.worker.onModuleDestroy().then(settled, (error) => {
    settled();
    return error;
  });
  await new Promise((r) => setImmediate(r));
  expect(disconnect).not.toHaveBeenCalled();
  expect(settled).not.toHaveBeenCalled();
  release({ prepared: true });
  await work;
  expect(await closed).toBeInstanceOf(Error);
  expect(disconnect).toHaveBeenCalledOnce();
});
