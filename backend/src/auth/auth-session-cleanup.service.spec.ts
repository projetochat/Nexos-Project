import { IdentitySessionCleanupWorker } from "./identity-session-cleanup.worker";
import { describe, expect, it, vi } from "vitest";
import { AuthSessionCleanupService } from "./auth-session-cleanup.service";

describe("AuthSessionCleanupService", () => {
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
      worker = new IdentitySessionCleanupWorker(prisma as never);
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
    const worker = new IdentitySessionCleanupWorker({
      $transaction: (work: (tx: unknown) => Promise<number>) =>
        work({ $executeRaw: execute, $queryRaw: vi.fn().mockResolvedValue([{ acquired: true }]) }),
    } as never);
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
