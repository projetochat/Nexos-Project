import { afterEach, expect, it, vi } from "vitest";
import { TicketProcessorsService } from "./ticket-processors.service";
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});
function fixture(gate?: () => boolean) {
  const jobs = Array.from({ length: 5 }, () => ({
    processPending: vi.fn().mockResolvedValue(undefined),
  }));
  return {
    jobs,
    worker: new TicketProcessorsService(...(jobs as [never, never, never, never, never]), gate),
  };
}
it.each([false, "throw"])("denies bootstrap and manual rounds when %s", async (state) => {
  vi.useFakeTimers();
  vi.stubEnv("TRIXUS_TICKETS_PROCESSORS_ENABLED", "true");
  const f = fixture(() => {
    if (state === "throw") throw Error("denied");
    return false;
  });
  f.worker.onApplicationBootstrap();
  await f.worker.processPending();
  await vi.advanceTimersByTimeAsync(3000);
  for (const job of f.jobs) expect(job.processPending).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
  await f.worker.onModuleDestroy();
});
it("preserves every flagged job and batch arguments without callback", async () => {
  vi.stubEnv("TRIXUS_TICKET_ATTACHMENT_RECONCILE_ENABLED", "true");
  vi.stubEnv("TRIXUS_TICKET_ATTACHMENT_RESCAN_ENABLED", "true");
  const f = fixture();
  await f.worker.processPending();
  for (const job of f.jobs) expect(job.processPending).toHaveBeenCalledOnce();
  expect(f.jobs[0].processPending).toHaveBeenCalledWith(25, expect.any(AbortSignal));
  expect(f.jobs[3].processPending).toHaveBeenCalledWith(5, expect.any(AbortSignal));
  await f.worker.onModuleDestroy();
});
it("rechecks admission between new parallel job launches", async () => {
  let allowed = true;
  const f = fixture(() => allowed);
  f.jobs[1].processPending.mockImplementationOnce(async () => {
    allowed = false;
  });
  await f.worker.processPending();
  expect(f.jobs[1].processPending).toHaveBeenCalledOnce();
  expect(f.jobs[0].processPending).not.toHaveBeenCalled();
  expect(f.jobs[2].processPending).not.toHaveBeenCalled();
  await f.worker.onModuleDestroy();
});
it("drains in-flight jobs and prevents overlapping or new rounds after loss", async () => {
  let allowed = true;
  let release!: () => void;
  const f = fixture(() => allowed);
  f.jobs[1].processPending.mockReturnValueOnce(
    new Promise<void>((r) => {
      release = r;
    }),
  );
  const round = f.worker.processPending();
  allowed = false;
  const again = f.worker.processPending();
  const done = vi.fn();
  const close = f.worker.onModuleDestroy().then(done);
  await Promise.resolve();
  expect(done).not.toHaveBeenCalled();
  expect(f.jobs[1].processPending).toHaveBeenCalledOnce();
  release();
  await Promise.all([round, again, close]);
  expect(done).toHaveBeenCalledOnce();
});
