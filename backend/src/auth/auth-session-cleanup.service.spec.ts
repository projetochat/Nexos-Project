import { IdentitySessionCleanupWorker } from "./identity-session-cleanup.worker";
import { describe, expect, it, vi } from "vitest";
import { AuthSessionCleanupService } from "./auth-session-cleanup.service";

describe("AuthSessionCleanupService", () => {
  it.each([
    undefined,
    () => false,
    () => {
      throw Error("synthetic gate failure");
    },
  ])("does not open a cleanup transaction without confirmed admission", async (admission) => {
    const transaction = vi.fn().mockResolvedValue(0);
    const worker = new IdentitySessionCleanupWorker(
      { $transaction: transaction } as never,
      admission,
    );
    await expect(worker.prune()).resolves.toBe(0);
    expect(transaction).not.toHaveBeenCalled();
  });
  it("rechecks admission after waiting for the transaction and advisory lock", async () => {
    let allowed = true;
    const execute = vi.fn().mockResolvedValue(1);
    const transaction = vi.fn(async (work) => {
      allowed = false;
      return work({
        $executeRaw: execute,
        $queryRaw: vi.fn().mockResolvedValue([{ acquired: true }]),
      });
    });
    const worker = new IdentitySessionCleanupWorker(
      { $transaction: transaction } as never,
      () => allowed,
    );
    await expect(worker.prune()).resolves.toBe(0);
    expect(transaction).toHaveBeenCalledOnce();
    expect(execute).not.toHaveBeenCalled();
  });
  it("blocks new cleanup while draining and awaits an already admitted transaction", async () => {
    let resolveDelete!: (value: number) => void;
    const execute = vi.fn(
      () =>
        new Promise<number>((resolve) => {
          resolveDelete = resolve;
        }),
    );
    const transaction = vi.fn((work) =>
      work({ $executeRaw: execute, $queryRaw: vi.fn().mockResolvedValue([{ acquired: true }]) }),
    );
    const worker = new IdentitySessionCleanupWorker(
      { $transaction: transaction } as never,
      () => true,
    );
    const first = worker.prune();
    expect(worker.prune()).toBe(first);
    await Promise.resolve();
    expect(execute).toHaveBeenCalledOnce();
    let drained = false;
    const close = worker.onModuleDestroy().then(() => {
      drained = true;
    });
    await Promise.resolve();
    expect(drained).toBe(false);
    await expect(worker.prune()).resolves.toBe(0);
    expect(transaction).toHaveBeenCalledOnce();
    resolveDelete(1);
    await expect(first).resolves.toBe(1);
    await close;
    expect(drained).toBe(true);
  });
  it("does not start DELETE after shutdown begins while the transaction lock result is pending", async () => {
    let releaseLock!: (value: Array<{ acquired: boolean }>) => void;
    const query = vi.fn(
      () =>
        new Promise<Array<{ acquired: boolean }>>((resolve) => {
          releaseLock = resolve;
        }),
    );
    const execute = vi.fn().mockResolvedValue(1);
    const transaction = vi.fn((work) => work({ $executeRaw: execute, $queryRaw: query }));
    const worker = new IdentitySessionCleanupWorker(
      { $transaction: transaction } as never,
      () => true,
    );
    const pruning = worker.prune();
    expect(query).toHaveBeenCalledOnce();
    let closed = false;
    const closing = worker.onModuleDestroy().then(() => {
      closed = true;
    });
    await Promise.resolve();
    expect(closed).toBe(false);
    releaseLock([{ acquired: true }]);
    await expect(pruning).resolves.toBe(0);
    await closing;
    expect(execute).not.toHaveBeenCalled();
    expect(closed).toBe(true);
  });
  it("keeps only the dedicated headless timer referenced", () => {
    const previous = process.env.TRIXUS_SESSION_CLEANUP_OWNER;
    const unref = vi.fn();
    const timer = { unref } as unknown as ReturnType<typeof setInterval>;
    const interval = vi.spyOn(globalThis, "setInterval").mockReturnValue(timer);
    const clear = vi.spyOn(globalThis, "clearInterval").mockImplementation(() => undefined);
    const execute = vi.fn().mockResolvedValue(0);
    const tx = { $executeRaw: execute, $queryRaw: vi.fn().mockResolvedValue([{ acquired: true }]) };
    const prisma = { $executeRaw: execute, $transaction: vi.fn((work) => work(tx)) };
    const legacy = new AuthSessionCleanupService(prisma as never),
      worker = new IdentitySessionCleanupWorker(prisma as never, () => true);
    try {
      process.env.TRIXUS_SESSION_CLEANUP_OWNER = "monolith";
      legacy.onModuleInit();
      expect(unref).toHaveBeenCalledTimes(1);
      process.env.TRIXUS_SESSION_CLEANUP_OWNER = "identity-worker";
      worker.onModuleInit();
      expect(unref).toHaveBeenCalledTimes(1);
      legacy.onModuleDestroy();
      worker.onModuleDestroy();
      expect(clear).toHaveBeenCalledTimes(2);
    } finally {
      interval.mockRestore();
      clear.mockRestore();
      if (previous === undefined) delete process.env.TRIXUS_SESSION_CLEANUP_OWNER;
      else process.env.TRIXUS_SESSION_CLEANUP_OWNER = previous;
    }
  });
  it.each(["monolith", "identity-worker"])("starts only the configured %s owner", async (owner) => {
    const previous = process.env.TRIXUS_SESSION_CLEANUP_OWNER;
    process.env.TRIXUS_SESSION_CLEANUP_OWNER = owner;
    const execute = vi.fn().mockResolvedValue(0);
    const legacy = new AuthSessionCleanupService({ $executeRaw: execute } as never);
    const worker = new IdentitySessionCleanupWorker(
      {
        $transaction: (work: (tx: unknown) => Promise<number>) =>
          work({
            $executeRaw: execute,
            $queryRaw: vi.fn().mockResolvedValue([{ acquired: true }]),
          }),
      } as never,
      () => true,
    );
    try {
      legacy.onModuleInit();
      worker.onModuleInit();
      await Promise.resolve();
      await Promise.resolve();
      expect(execute).toHaveBeenCalledTimes(1);
    } finally {
      legacy.onModuleDestroy();
      worker.onModuleDestroy();
      if (previous === undefined) delete process.env.TRIXUS_SESSION_CLEANUP_OWNER;
      else process.env.TRIXUS_SESSION_CLEANUP_OWNER = previous;
    }
  });
  it("runs a bounded database cleanup outside request handling", async () => {
    const execute = vi.fn().mockResolvedValue(37);
    const service = new AuthSessionCleanupService({ $executeRaw: execute } as never);

    await expect(service.prune()).resolves.toBe(37);
    expect(execute).toHaveBeenCalledOnce();
    const query = execute.mock.calls[0]?.[0] as { strings?: string[] };
    expect(query.strings?.join(" ")).toContain("LIMIT 1000");
  });
});
