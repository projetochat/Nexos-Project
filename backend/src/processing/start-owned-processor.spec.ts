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
