import { describe, it, expect, vi } from "vitest";
import { RealtimeService } from "./realtime.service";

describe("independent realtime lifecycle", () => {
  it("probes current publisher and subscriber state rather than the initial adapter flag", async () => {
    const service = new RealtimeService({} as never, {} as never);
    const publisher = {
      status: "ready",
      ping: vi.fn().mockResolvedValue("PONG"),
      disconnect: vi.fn(),
      quit: vi.fn().mockResolvedValue("OK"),
    };
    const subscriber = {
      status: "ready",
      disconnect: vi.fn(),
      quit: vi.fn().mockResolvedValue("OK"),
    };
    service["adapter"] = "redis_degraded";
    service["adapterInstalled"] = true;
    service["adapterClients"] = [publisher, subscriber] as never;
    expect(await service.sharedAdapterReadiness()).toBe(true);
    subscriber.status = "reconnecting";
    expect(await service.sharedAdapterReadiness()).toBe(false);
    subscriber.status = "ready";
    publisher.ping.mockRejectedValue(new Error("redis down"));
    expect(await service.sharedAdapterReadiness()).toBe(false);
    publisher.ping.mockResolvedValue("PONG");
    expect(await service.sharedAdapterReadiness()).toBe(true);
    const emit = vi.fn();
    service["server"] = { to: () => ({ emit }) } as never;
    service.onModuleDestroy();
    service.publishPresence("tenant-a", {
      membershipId: "member-a",
      userId: "user-a",
      status: "offline",
    });
    expect(emit).not.toHaveBeenCalled();
    expect(publisher.disconnect).not.toHaveBeenCalled();
    await service.onApplicationShutdown();
    expect(publisher.disconnect).toHaveBeenCalledOnce();
    expect(subscriber.disconnect).toHaveBeenCalledOnce();
    expect(await service.sharedAdapterReadiness()).toBe(false);
  });
});

it("drains an in-flight publication before returning from module destruction", async () => {
  const service = new RealtimeService(
    {
      get: (key: string) =>
        key === "TRIXUS_REALTIME_REDIS_ADAPTER_ENABLED"
          ? "false"
          : key === "TRIXUS_REALTIME_ENABLED"
            ? "true"
            : undefined,
    } as never,
    {} as never,
  );
  service["server"] = {} as never;
  let finish!: () => void;
  const work = new Promise<void>((resolve) => {
    finish = resolve;
  });
  vi.spyOn(
    service as unknown as { publishScoped: () => Promise<void> },
    "publishScoped",
  ).mockImplementation(() => work);
  const delivery = service.publishAwaitable(
    { tenantId: "tenant-a" },
    "authorization.updated",
    {},
    { eventId: "event-a", occurredAt: new Date() },
  );
  let closed = false;
  const closing = service.onModuleDestroy().then(() => {
    closed = true;
  });
  await Promise.resolve();
  expect(closed).toBe(false);
  finish();
  await Promise.all([closing, delivery]);
  expect(closed).toBe(true);
  await expect(
    service.publishAwaitable(
      { tenantId: "tenant-a" },
      "authorization.updated",
      {},
      { eventId: "event-b", occurredAt: new Date() },
    ),
  ).rejects.toMatchObject({ status: 503 });
});

it("bounds the publication drain when Redis keeps its socket open but never answers PING", async () => {
  vi.useFakeTimers();
  try {
    const service = new RealtimeService(
      {
        get: (key: string) =>
          ["TRIXUS_REALTIME_ENABLED", "TRIXUS_REALTIME_REDIS_ADAPTER_ENABLED"].includes(key)
            ? "true"
            : undefined,
      } as never,
      {} as never,
    );
    const client = {
      status: "ready",
      ping: vi.fn(() => new Promise(() => {})),
      quit: vi.fn().mockResolvedValue("OK"),
      disconnect: vi.fn(),
    };
    service["server"] = {} as never;
    service["adapterInstalled"] = true;
    service["adapterClients"] = [client, client] as never;
    const delivery = service.publishAwaitable(
      { tenantId: "tenant-a" },
      "authorization.updated",
      {},
      { eventId: "event-a", occurredAt: new Date() },
    );
    const rejected = expect(delivery).rejects.toMatchObject({ status: 503 });
    const closing = service.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(1000);
    await Promise.all([closing, rejected]);
    await service.onApplicationShutdown();
    expect(client.disconnect).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});
