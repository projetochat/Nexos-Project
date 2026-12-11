import { afterEach, describe, expect, it, vi } from "vitest";
import { DirectoryEventOutboxWorker } from "./directory-event-outbox.worker";
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});
function fixture(gate?: () => boolean) {
  const prisma = {
    outboxEvent: {
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      findMany: vi.fn().mockResolvedValue([]),
    },
  };
  const bridge = { deliverEvent: vi.fn().mockResolvedValue(undefined) };
  const worker = new DirectoryEventOutboxWorker(prisma as never, bridge as never, gate);
  return { prisma, worker, bridge };
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
const event = (id: string) => ({
  id,
  tenantId: "synthetic-tenant",
  type: "directory.event.publish.requested",
  attempts: 0,
  payload: { operation: "event.contact", input: { tenantId: "synthetic-tenant", contactId: id } },
});
describe("Directory events new round admission", () => {
  it.each([false, "throw"])("denies bootstrap and direct rounds when %s", async (state) => {
    vi.useFakeTimers();
    vi.stubEnv("TRIXUS_DIRECTORY_EVENT_WORKER_ENABLED", "true");
    const f = fixture(() => {
      if (state === "throw") throw Error("unavailable");
      return false;
    });
    f.worker.onApplicationBootstrap();
    await f.worker.processPending();
    await vi.advanceTimersByTimeAsync(5000);
    expect(f.prisma.outboxEvent.updateMany).not.toHaveBeenCalled();
    expect(f.prisma.outboxEvent.findMany).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    await f.worker.onModuleDestroy();
  });
  it("preserves legacy permission without a callback", async () => {
    const f = fixture();
    await f.worker.processPending();
    expect(f.prisma.outboxEvent.findMany).toHaveBeenCalledOnce();
    await f.worker.onModuleDestroy();
  });
  it("denies a new round after ownership changes without requiring shutdown", async () => {
    let allowed = true;
    const f = fixture(() => allowed);
    await f.worker.processPending();
    allowed = false;
    await f.worker.processPending();
    expect(f.prisma.outboxEvent.findMany).toHaveBeenCalledOnce();
    await f.worker.onModuleDestroy();
  });
  it("drains an admitted round but denies later rounds", async () => {
    let allowed = true;
    let resolve!: (v: never[]) => void;
    const f = fixture(() => allowed);
    f.prisma.outboxEvent.findMany.mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
    const round = f.worker.processPending();
    await Promise.resolve();
    allowed = false;
    const done = vi.fn();
    const closing = f.worker.onModuleDestroy().then(done);
    await Promise.resolve();
    expect(done).not.toHaveBeenCalled();
    resolve([]);
    await round;
    await closing;
    await f.worker.processPending();
    expect(f.prisma.outboxEvent.findMany).toHaveBeenCalledOnce();
  });
  it("does not SELECT after ownership is lost during recovery", async () => {
    let allowed = true;
    const f = fixture(() => allowed);
    const recovery = deferred<{ count: number }>();
    f.prisma.outboxEvent.updateMany.mockReturnValueOnce(recovery.promise);
    const round = f.worker.processPending();
    allowed = false;
    recovery.resolve({ count: 0 });
    await round;
    expect(f.prisma.outboxEvent.findMany).not.toHaveBeenCalled();
    expect(f.bridge.deliverEvent).not.toHaveBeenCalled();
  });
  it.each([false, "throw"])(
    "does not CLAIM after ownership changes during SELECT (%s)",
    async (state) => {
      let admission: boolean | string = true;
      const f = fixture(() => {
        if (admission === "throw") throw Error("synthetic");
        return admission === true;
      });
      const selection = deferred<ReturnType<typeof event>[]>();
      f.prisma.outboxEvent.findMany.mockReturnValueOnce(selection.promise);
      const round = f.worker.processPending();
      await vi.waitFor(() => expect(f.prisma.outboxEvent.findMany).toHaveBeenCalledOnce());
      admission = state;
      selection.resolve([event("first")]);
      await round;
      expect(f.prisma.outboxEvent.updateMany).toHaveBeenCalledOnce();
      expect(f.bridge.deliverEvent).not.toHaveBeenCalled();
    },
  );
  it.each([
    { state: "lost", attempts: 0 },
    { state: "throw", attempts: 0 },
    { state: "drain", attempts: 0 },
    { state: "lost", attempts: 24 },
  ])(
    "settles known pre-delivery abort without resetting attempts after $state at attempt $attempts",
    async ({ state, attempts }) => {
      let admission: boolean | string = true;
      const f = fixture(() => {
        if (admission === "throw") throw Error("synthetic");
        return admission === true;
      });
      const claiming = deferred<{ count: number }>();
      f.prisma.outboxEvent.updateMany
        .mockResolvedValueOnce({ count: 0 })
        .mockReturnValueOnce(claiming.promise)
        .mockResolvedValueOnce({ count: 1 });
      f.prisma.outboxEvent.findMany.mockResolvedValueOnce([{ ...event("first"), attempts }]);
      const round = f.worker.processPending();
      await vi.waitFor(() => expect(f.prisma.outboxEvent.updateMany).toHaveBeenCalledTimes(2));
      let closing: Promise<void> | undefined;
      if (state === "drain") closing = f.worker.onModuleDestroy();
      else admission = state === "throw" ? "throw" : false;
      claiming.resolve({ count: 1 });
      await round;
      await closing;
      expect(f.bridge.deliverEvent).not.toHaveBeenCalled();
      expect(f.prisma.outboxEvent.updateMany).toHaveBeenCalledTimes(3);
      expect(f.prisma.outboxEvent.updateMany.mock.calls[1][0]).toMatchObject({
        data: { status: "PROCESSING", attempts: { increment: 1 } },
      });
      expect(f.prisma.outboxEvent.updateMany.mock.calls[2][0]).toEqual({
        where: {
          id: "first",
          tenantId: "synthetic-tenant",
          type: "directory.event.publish.requested",
          status: "PROCESSING",
          processingAt: f.prisma.outboxEvent.updateMany.mock.calls[1][0].data.processingAt,
          attempts: attempts + 1,
        },
        data: {
          status: "FAILED",
          processingAt: null,
          lastError: "DIRECTORY_ADMISSION_ENDED_BEFORE_DELIVERY",
        },
      });
      expect(f.prisma.outboxEvent.updateMany.mock.calls[2][0].data).not.toHaveProperty("attempts");
      // The unchanged attempts<25 poll does not retry the last attempt automatically.
      expect(f.prisma.outboxEvent.findMany.mock.calls[0][0].where.attempts).toEqual({ lt: 25 });
    },
  );
  it("does not overwrite a changed claimant when known-abort CAS is lost", async () => {
    let allowed = true;
    const f = fixture(() => allowed);
    f.prisma.outboxEvent.findMany.mockResolvedValueOnce([event("first")]);
    f.prisma.outboxEvent.updateMany
      .mockResolvedValueOnce({ count: 0 })
      .mockImplementationOnce(async () => {
        allowed = false;
        return { count: 1 };
      })
      .mockResolvedValueOnce({ count: 0 });
    await f.worker.processPending();
    expect(f.prisma.outboxEvent.updateMany).toHaveBeenCalledTimes(3);
    expect(f.prisma.outboxEvent.updateMany.mock.calls[2][0].where).toMatchObject({
      id: "first",
      tenantId: "synthetic-tenant",
      status: "PROCESSING",
      attempts: 1,
      processingAt: f.prisma.outboxEvent.updateMany.mock.calls[1][0].data.processingAt,
    });
    expect(f.bridge.deliverEvent).not.toHaveBeenCalled();
  });
  it("propagates known-abort persistence failure without dispatch or automatic retry", async () => {
    let allowed = true;
    const f = fixture(() => allowed);
    f.prisma.outboxEvent.findMany.mockResolvedValueOnce([event("first")]);
    f.prisma.outboxEvent.updateMany
      .mockResolvedValueOnce({ count: 0 })
      .mockImplementationOnce(async () => {
        allowed = false;
        return { count: 1 };
      })
      .mockRejectedValueOnce(Error("synthetic settlement failure"));
    await expect(f.worker.processPending()).rejects.toThrow("synthetic settlement failure");
    await f.worker.processPending();
    expect(f.prisma.outboxEvent.updateMany).toHaveBeenCalledTimes(3);
    expect(f.bridge.deliverEvent).not.toHaveBeenCalled();
  });
  it.each(["lost", "throw", "drain"])(
    "awaits started delivery and its CAS acknowledgement without a next claim after %s",
    async (state) => {
      let admission: boolean | string = true;
      const f = fixture(() => {
        if (admission === "throw") throw Error("synthetic");
        return admission === true;
      });
      const delivery = deferred<void>();
      f.prisma.outboxEvent.updateMany.mockResolvedValue({ count: 1 });
      f.prisma.outboxEvent.findMany.mockResolvedValue([event("first"), event("second")]);
      f.bridge.deliverEvent.mockReturnValueOnce(delivery.promise);
      const round = f.worker.processPending();
      await vi.waitFor(() => expect(f.bridge.deliverEvent).toHaveBeenCalledOnce());
      const done = vi.fn();
      if (state !== "drain") admission = state === "throw" ? "throw" : false;
      const closing = (state === "drain" ? f.worker.onModuleDestroy() : round).then(done);
      await Promise.resolve();
      expect(done).not.toHaveBeenCalled();
      delivery.resolve();
      await round;
      await closing;
      expect(f.bridge.deliverEvent).toHaveBeenCalledOnce();
      expect(f.prisma.outboxEvent.updateMany).toHaveBeenCalledTimes(3);
      expect(f.prisma.outboxEvent.updateMany.mock.calls[2][0]).toMatchObject({
        where: { id: "first", tenantId: "synthetic-tenant", status: "PROCESSING", attempts: 1 },
        data: { status: "PROCESSED", processingAt: null, lastError: null },
      });
      await f.worker.onModuleDestroy();
    },
  );
  it("preserves the legacy multi-item claim, payload and acknowledgement flow", async () => {
    const f = fixture();
    const first = event("first"),
      second = event("second");
    f.prisma.outboxEvent.updateMany.mockResolvedValue({ count: 1 });
    f.prisma.outboxEvent.findMany.mockResolvedValue([first, second]);
    await f.worker.processPending();
    expect(f.bridge.deliverEvent.mock.calls).toEqual([
      ["event.contact", first.payload.input],
      ["event.contact", second.payload.input],
    ]);
    expect(f.prisma.outboxEvent.updateMany).toHaveBeenCalledTimes(5);
    expect(f.prisma.outboxEvent.findMany.mock.calls[0][0]).toMatchObject({
      take: 25,
      orderBy: { createdAt: "asc" },
    });
  });
});
