import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
const state = vi.hoisted(() => ({ query: vi.fn(), disconnect: vi.fn(), transaction: vi.fn() }));
vi.mock("../generated/prisma", async (original) => {
  const actual = await original<typeof import("../generated/prisma")>();
  return {
    ...actual,
    PrismaClient: class {
      $queryRaw = state.query;
      $disconnect = state.disconnect;
      $transaction = (work: (db: unknown) => unknown) => work(this);
    },
  };
});
import { startOwnedProcessor } from "./start-owned-processor";
import { Prisma } from "../generated/prisma";
beforeEach(() => {
  vi.stubEnv(
    "DATABASE_URL",
    "postgresql://business:synthetic@127.0.0.1:5432/disposable?connection_limit=2",
  );
  vi.stubEnv(
    "TRIXUS_PROCESSOR_OWNERSHIP_DATABASE_URL",
    "postgresql://control:synthetic@127.0.0.1:5432/disposable",
  );
  vi.stubEnv("TRIXUS_PROCESSOR_OWNER_ID", "test");
  vi.stubEnv("TRIXUS_DATABASE_POOL_MAX", "2");
  vi.stubEnv("TRIXUS_PROCESSOR_VERSION", "N");
  vi.stubEnv("TRIXUS_PROCESSOR_EPOCH", "1");
  state.query.mockReset().mockResolvedValue([{ ok: true }]);
  state.disconnect.mockReset().mockResolvedValue(undefined);
});
afterEach(() => vi.unstubAllEnvs());
describe("owned processor conservative shutdown", () => {
  it("does not announce successful startup when ownership fails while boot is pending", async () => {
    vi.useFakeTimers();
    const previousExit = process.exitCode;
    let finishBoot!: (app: { close(): Promise<void> }) => void;
    const boot = new Promise<{ close(): Promise<void> }>((resolve) => {
      finishBoot = resolve;
    });
    const app = { close: vi.fn().mockResolvedValue(undefined) };
    try {
      vi.stubEnv("TRIXUS_PROCESSOR_LEASE_SECONDS", "5");
      const starting = startOwnedProcessor(["test.lane"], () => boot);
      await vi.advanceTimersByTimeAsync(0);
      state.query.mockRejectedValueOnce(Error("synthetic connection failure"));
      await vi.advanceTimersByTimeAsync(1700);
      const outcome = expect(starting).rejects.toThrow("PROCESSOR_CLOSED_DURING_BOOT");
      finishBoot(app);
      await outcome;
      expect(app.close).toHaveBeenCalledOnce();
      expect(state.disconnect).toHaveBeenCalledOnce();
    } finally {
      process.exitCode = previousExit;
      vi.useRealTimers();
    }
  });
  it("blocks admission before waiting for a pending heartbeat and cannot reopen on late success", async () => {
    vi.useFakeTimers();
    const previousExit = process.exitCode;
    let finish!: (value: Array<{ ok: boolean }>) => void;
    const pending = new Promise<Array<{ ok: boolean }>>((resolve) => {
      finish = resolve;
    });
    const app = { close: vi.fn().mockResolvedValue(undefined) };
    try {
      vi.stubEnv("TRIXUS_PROCESSOR_LEASE_SECONDS", "5");
      const run = await startOwnedProcessor(["test.lane"], async (admission) => {
        expect(admission.canStartWork()).toBe(true);
        return app;
      });
      state.query.mockReturnValueOnce(pending);
      await vi.advanceTimersByTimeAsync(1700);
      const closing = run.close();
      expect(run.admission.canStartWork()).toBe(false);
      expect(app.close).not.toHaveBeenCalled();
      finish([{ ok: true }]);
      await closing;
      expect(run.admission.canStartWork()).toBe(false);
      expect(app.close).toHaveBeenCalledOnce();
      expect(process.exitCode).toBe(previousExit);
    } finally {
      process.exitCode = previousExit;
      vi.useRealTimers();
    }
  });

  it("observes expiry on a tick while heartbeat hangs without releasing ownership early", async () => {
    vi.useFakeTimers();
    const previousExit = process.exitCode;
    let now = 0;
    let finish!: (value: Array<{ ok: boolean }>) => void;
    const pending = new Promise<Array<{ ok: boolean }>>((resolve) => {
      finish = resolve;
    });
    const app = { close: vi.fn().mockResolvedValue(undefined) };
    let run: Awaited<ReturnType<typeof startOwnedProcessor<typeof app>>> | undefined;
    try {
      vi.stubEnv("TRIXUS_PROCESSOR_LEASE_SECONDS", "5");
      run = await startOwnedProcessor(
        ["test.lane"],
        async () => app,
        () => now,
      );
      const blocked = vi.fn();
      run.admission.onBlocked(blocked);
      state.query.mockReturnValueOnce(pending);
      now = 1000;
      await vi.advanceTimersByTimeAsync(1700);
      expect(state.query).toHaveBeenCalledTimes(2); // acquire + one pending renew
      now = 4000;
      await vi.advanceTimersByTimeAsync(1700);
      expect(blocked).toHaveBeenCalledExactlyOnceWith("EXPIRED");
      expect(state.query).toHaveBeenCalledTimes(2); // no drain/release or overlapping renewal
      expect(app.close).not.toHaveBeenCalled();
      expect(state.disconnect).not.toHaveBeenCalled();
      finish([{ ok: true }]);
      await run.close();
      expect(blocked).toHaveBeenCalledTimes(1);
      expect(run.admission.canStartWork()).toBe(false);
      expect(app.close).toHaveBeenCalledOnce();
      expect(state.query).toHaveBeenCalledTimes(4); // drain and completed drain only after renew settles
    } finally {
      finish?.([{ ok: true }]);
      await run?.close();
      process.exitCode = previousExit;
      vi.useRealTimers();
    }
  });

  it("blocks admission at the conservative deadline even before another heartbeat", async () => {
    let now = 0;
    vi.stubEnv("TRIXUS_PROCESSOR_LEASE_SECONDS", "5");
    const run = await startOwnedProcessor(
      ["test.lane"],
      async () => ({ close: vi.fn() }),
      () => now,
    );
    expect(run.admission.canStartWork()).toBe(true);
    now = 4000;
    expect(run.admission.canStartWork()).toBe(false);
    await run.close();
  });
  it("reproduces application shutdown on a connection failure during renewal", async () => {
    vi.useFakeTimers();
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const previousExit = process.exitCode;
    try {
      const app = { close: vi.fn().mockResolvedValue(undefined) };
      vi.stubEnv("TRIXUS_PROCESSOR_LEASE_SECONDS", "5");
      const run = await startOwnedProcessor(["test.lane"], async () => app);
      state.query.mockRejectedValueOnce(
        new Prisma.PrismaClientKnownRequestError(
          "synthetic secret postgresql://password@host SELECT sensitive",
          { code: "P2037", clientVersion: "test", meta: { token: "secret" } },
        ),
      );
      await vi.advanceTimersByTimeAsync(1700);
      expect(app.close).toHaveBeenCalledOnce();
      expect(state.disconnect).toHaveBeenCalledOnce();
      expect(process.exitCode).toBe(1);
      expect(JSON.parse(log.mock.calls[0][0])).toEqual({
        event: "processor.renew.failed",
        reason: "RENEWAL_FAILED",
        prismaCode: "P2037",
      });
      expect(JSON.stringify(log.mock.calls)).not.toMatch(/secret|password|SELECT|sensitive/);
      await run.close();
      expect(app.close).toHaveBeenCalledOnce();
    } finally {
      log.mockRestore();
      process.exitCode = previousExit;
      vi.useRealTimers();
    }
  });
  it("disconnects control but does not release ownership after worker drain failure", async () => {
    const app = { close: vi.fn().mockRejectedValue(Error("worker still busy")) };
    const run = await startOwnedProcessor(["test.lane"], async () => app);
    await expect(run.close()).rejects.toThrow("worker still busy");
    expect(state.disconnect).toHaveBeenCalledOnce();
    const drains = state.query.mock.calls
      .map(([sql]) => sql)
      .filter((sql) => sql.sql.includes("processor_drain"));
    expect(drains).toHaveLength(1);
    expect(drains[0].values.at(-1)).toBe(false);
  });
  it("disconnects when final ownership acknowledgement fails", async () => {
    const run = await startOwnedProcessor(["test.lane"], async () => ({
      close: vi.fn().mockResolvedValue(undefined),
    }));
    state.query.mockResolvedValueOnce([{ ok: true }]).mockResolvedValueOnce([{ ok: false }]);
    await expect(run.close()).rejects.toThrow("DRAIN_NOT_ACKNOWLEDGED");
    expect(state.disconnect).toHaveBeenCalledOnce();
  });
  it("closes once and removes signal listeners only after work drains", async () => {
    const before = process.listenerCount("SIGTERM"),
      app = { close: vi.fn().mockResolvedValue(undefined) };
    const run = await startOwnedProcessor(["test.lane"], async () => app);
    expect(process.listenerCount("SIGTERM")).toBe(before + 1);
    await Promise.all([run.close(), run.close()]);
    expect(app.close).toHaveBeenCalledOnce();
    expect(state.disconnect).toHaveBeenCalledOnce();
    expect(process.listenerCount("SIGTERM")).toBe(before);
  });
  it("stops and drains after heartbeat loss without deadlocking its own renewal", async () => {
    vi.useFakeTimers();
    const previousExit = process.exitCode;
    try {
      const app = { close: vi.fn().mockResolvedValue(undefined) };
      vi.stubEnv("TRIXUS_PROCESSOR_LEASE_SECONDS", "5");
      const run = await startOwnedProcessor(["test.lane"], async () => app);
      state.query.mockResolvedValueOnce([{ ok: false }]).mockResolvedValue([{ ok: true }]);
      await vi.advanceTimersByTimeAsync(1700);
      await run.close();
      expect(app.close).toHaveBeenCalledOnce();
      expect(state.disconnect).toHaveBeenCalledOnce();
      expect(process.exitCode).toBe(1);
    } finally {
      process.exitCode = previousExit;
      vi.useRealTimers();
    }
  });
  it("rejects aliased business credentials and alternate schema before bootstrap", async () => {
    const boot = vi.fn();
    vi.stubEnv(
      "TRIXUS_PROCESSOR_OWNERSHIP_DATABASE_URL",
      "postgresql://%62usiness:synthetic@127.0.0.1:5432/disposable",
    );
    await expect(startOwnedProcessor(["test.lane"], boot)).rejects.toThrow("DEDICATED");
    vi.stubEnv(
      "TRIXUS_PROCESSOR_OWNERSHIP_DATABASE_URL",
      "postgresql://control:synthetic@127.0.0.1:5432/disposable?schema=shadow",
    );
    await expect(startOwnedProcessor(["test.lane"], boot)).rejects.toThrow("DEDICATED");
    expect(boot).not.toHaveBeenCalled();
  });
});
