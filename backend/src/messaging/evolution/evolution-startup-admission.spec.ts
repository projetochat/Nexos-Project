import { afterEach, expect, it, vi } from "vitest";
vi.mock("./evolution.config", () => ({
  evolutionConfigFromEnv: vi.fn(() => ({
    webhookPublicUrl: "https://synthetic.invalid",
    webhookSecret: "synthetic",
  })),
  assertEvolutionConfigured: vi.fn(() => true),
}));
import { EvolutionStartupService } from "./evolution-startup.service";
import { evolutionConfigFromEnv } from "./evolution.config";
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});
it.each([false, "throw"])(
  "denies bootstrap before config and reconciliation when %s",
  async (state) => {
    vi.useFakeTimers();
    const connections = { reconcileConnectedWebhooks: vi.fn().mockResolvedValue({ scanned: 0 }) };
    const worker = new EvolutionStartupService(connections as never, () => {
      if (state === "throw") throw Error("denied");
      return false;
    });
    await worker.onModuleInit();
    await vi.advanceTimersByTimeAsync(1200000);
    expect(evolutionConfigFromEnv).not.toHaveBeenCalled();
    expect(connections.reconcileConnectedWebhooks).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    await worker.onModuleDestroy();
  },
);
it("preserves legacy init and ten minute cadence without callback", async () => {
  vi.useFakeTimers();
  const connections = { reconcileConnectedWebhooks: vi.fn().mockResolvedValue({ scanned: 0 }) };
  const worker = new EvolutionStartupService(connections as never);
  await worker.onModuleInit();
  await vi.advanceTimersByTimeAsync(600000);
  expect(connections.reconcileConnectedWebhooks).toHaveBeenCalledTimes(2);
  await worker.onModuleDestroy();
});
it("denies later rounds while draining already admitted reconciliation", async () => {
  vi.useFakeTimers();
  let allowed = true;
  let release!: (v: { scanned: number }) => void;
  const connections = {
    reconcileConnectedWebhooks: vi.fn().mockImplementationOnce(
      () =>
        new Promise((r) => {
          release = r;
        }),
    ),
  };
  const worker = new EvolutionStartupService(connections as never, () => allowed);
  const init = worker.onModuleInit();
  allowed = false;
  const done = vi.fn();
  const closing = worker.onModuleDestroy().then(done);
  await Promise.resolve();
  expect(done).not.toHaveBeenCalled();
  release({ scanned: 0 });
  await init;
  await closing;
  await vi.advanceTimersByTimeAsync(1200000);
  expect(connections.reconcileConnectedWebhooks).toHaveBeenCalledOnce();
});
it("denies new timer rounds after admission loss", async () => {
  vi.useFakeTimers();
  let allowed = true;
  const connections = { reconcileConnectedWebhooks: vi.fn().mockResolvedValue({ scanned: 0 }) };
  const worker = new EvolutionStartupService(connections as never, () => allowed);
  await worker.onModuleInit();
  allowed = false;
  await vi.advanceTimersByTimeAsync(1200000);
  expect(connections.reconcileConnectedWebhooks).toHaveBeenCalledOnce();
  await worker.onModuleDestroy();
});

it("creates only one timer when concurrent initialization awaits the same reconciliation", async () => {
  vi.useFakeTimers();
  let release!: (v: { scanned: number }) => void;
  const connections = {
    reconcileConnectedWebhooks: vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((r) => {
            release = r;
          }),
      )
      .mockResolvedValue({ scanned: 0 }),
  };
  const worker = new EvolutionStartupService(connections as never, () => true);
  const first = worker.onModuleInit();
  const second = worker.onModuleInit();
  expect(connections.reconcileConnectedWebhooks).toHaveBeenCalledOnce();
  release({ scanned: 0 });
  await Promise.all([first, second]);
  expect(vi.getTimerCount()).toBe(1);
  await vi.advanceTimersByTimeAsync(600000);
  expect(connections.reconcileConnectedWebhooks).toHaveBeenCalledTimes(2);
  await worker.onModuleDestroy();
  expect(vi.getTimerCount()).toBe(0);
});
