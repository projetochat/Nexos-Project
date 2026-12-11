import { afterEach, describe, expect, it, vi } from "vitest";
import { HistoryRetentionService } from "./history-retention.service";
import { HistoryRetentionWorker } from "./history-retention.worker";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});
function fixture() {
  const policy = { tenant_id: "tenant-a", days: 30, media: true, texts: false };
  const execute = vi.fn().mockResolvedValue(1);
  const tx = {
    $queryRaw: vi.fn(async (query: { sql: string }) => {
      if (query.sql.includes("FOR SHARE")) return [{ tenant_id: "tenant-a" }];
      if (query.sql.includes("FROM public.conversations")) return [{ id: "eligible" }];
      if (query.sql.includes("FROM public.outbox_events")) return [];
      if (query.sql.includes("SELECT m.id"))
        return [{ id: "message-a", mediaStorageKey: "synthetic-object", changed: true }];
      throw Error("Unexpected transaction query");
    }),
    $executeRaw: execute,
    outboxEvent: { create: vi.fn().mockResolvedValue({}) },
  };
  const transaction = vi.fn(async (work: (transaction: typeof tx) => Promise<boolean>) => work(tx));
  const db = {
    $queryRaw: vi.fn(async (query: { sql: string }) => {
      if (query.sql.includes("SELECT tenant_id,days")) return [policy];
      if (query.sql.includes("SELECT enabled,days"))
        return [{ ...policy, enabled: true, revision: 1 }];
      if (query.sql.includes("SELECT c.id"))
        return [{ id: "conversation-a" }, { id: "conversation-b" }];
      throw Error("Unexpected outer query");
    }),
    $transaction: transaction,
  };
  const entitlement = vi.fn().mockResolvedValue(undefined);
  const service = new HistoryRetentionService(
    db as never,
    {} as never,
    { assertFeature: entitlement } as never,
  );
  return { service, db, tx, transaction, execute };
}
describe("automatic retention item admission", () => {
  it("commits an admitted conversation but starts no second transaction after lease loss", async () => {
    const f = fixture();
    let allowed = true;
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    f.transaction.mockImplementationOnce(async (work) => {
      await pending;
      return work(f.tx);
    });
    const round = f.service.cleanConfigured(() => allowed);
    await vi.waitFor(() => expect(f.transaction).toHaveBeenCalledOnce());
    allowed = false;
    release();
    await round;
    expect(f.transaction).toHaveBeenCalledOnce();
    expect(f.execute).toHaveBeenCalledTimes(2);
    expect(f.tx.outboxEvent.create).toHaveBeenCalledWith({
      data: {
        tenantId: "tenant-a",
        aggregateId: "conversation-a",
        type: "messaging.media.cleanup.requested",
        payload: { objectKeys: ["synthetic-object"], preserveSharedReferences: true },
      },
    });
  });
  it("does not advance an automatic batch cursor past the last admitted conversation", async () => {
    const f = fixture();
    let allowed = true;
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    f.transaction.mockImplementationOnce(async (work) => {
      await pending;
      return work(f.tx);
    });
    const batch = f.service.cleanBatch(
      "tenant-a",
      new Date("2026-11-01T00:00:00Z"),
      100,
      undefined,
      30,
      undefined,
      { media: true, texts: false },
      () => allowed,
    );
    await vi.waitFor(() => expect(f.transaction).toHaveBeenCalledOnce());
    allowed = false;
    release();
    await expect(batch).resolves.toEqual({
      deleted: 1,
      preserved: 0,
      hasMore: false,
      cursor: "conversation-a",
    });
    expect(f.transaction).toHaveBeenCalledOnce();
  });
  it("starts no batch if ownership is lost during the configuration read", async () => {
    const f = fixture();
    let allowed = true;
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    const configuration = vi.spyOn(f.service, "configuration").mockImplementation(async () => {
      await pending;
      return { enabled: true, days: 30, revision: 1, media: true, texts: false };
    });
    const batch = vi.spyOn(f.service, "cleanBatch");
    const round = f.service.cleanConfigured(() => allowed);
    await vi.waitFor(() => expect(configuration).toHaveBeenCalledOnce());
    allowed = false;
    release();
    await round;
    expect(batch).not.toHaveBeenCalled();
    expect(f.transaction).not.toHaveBeenCalled();
  });
  it("preserves manual processing of both conversations without an admission callback", async () => {
    const f = fixture();
    await expect(
      f.service.cleanBatch("tenant-a", new Date("2026-11-01T00:00:00Z")),
    ).resolves.toEqual({ deleted: 2, preserved: 0, hasMore: false, cursor: "conversation-b" });
    expect(f.transaction).toHaveBeenCalledTimes(2);
    expect(f.tx.outboxEvent.create).toHaveBeenCalledTimes(2);
  });
  it.each([
    () => false,
    () => {
      throw Error("synthetic lease failure");
    },
  ])("does not query tenants without admission", async (gate) => {
    const f = fixture();
    await f.service.cleanConfigured(gate);
    expect(f.db.$queryRaw).not.toHaveBeenCalled();
    expect(f.transaction).not.toHaveBeenCalled();
  });
  it("passes a live gate from the worker without interrupting its admitted cycle", async () => {
    vi.useFakeTimers();
    vi.stubEnv("TRIXUS_INACTIVITY_PROCESSOR_ENABLED", "true");
    let allowed = true;
    const cleanConfigured = vi.fn().mockResolvedValue(undefined);
    const worker = new HistoryRetentionWorker({ cleanConfigured } as never, () => allowed);
    worker.onApplicationBootstrap();
    const gate = cleanConfigured.mock.calls[0][0] as () => boolean;
    expect(gate()).toBe(true);
    allowed = false;
    expect(gate()).toBe(false);
    allowed = true;
    await worker.onModuleDestroy();
    expect(gate()).toBe(false);
  });
});
