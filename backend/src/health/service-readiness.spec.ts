import { describe, it, expect, vi } from "vitest";
import { ConfigService } from "@nestjs/config";
import { ServiceReadiness, ServiceReadinessController } from "./service-readiness.module";

describe("independent API readiness", () => {
  it("requires every registered dependency and hides its errors", async () => {
    const db = { $queryRaw: vi.fn().mockResolvedValue([]) };
    const readiness = new ServiceReadiness(db as never, new ConfigService({}));
    readiness.register("storage", async () => {
      throw new Error("private storage details");
    });
    readiness.register("realtime", async () => true);
    expect(await readiness.snapshot()).toEqual({
      status: "not_ready",
      checks: { storage: "unavailable", realtime: "ok", database: "ok" },
    });
    expect(() => readiness.register("storage", async () => true)).toThrow();
    expect(() => readiness.register("database", async () => true)).toThrow();
  });
  it("queries only database and never exposes connection errors", async () => {
    const db = { $queryRaw: vi.fn().mockRejectedValue(new Error("secret connection information")) };
    const readiness = new ServiceReadiness(db as never, new ConfigService({}));
    const result = await readiness.snapshot();
    expect(result).toEqual({ status: "not_ready", checks: { database: "unavailable" } });
    expect(JSON.stringify(result)).not.toContain("secret");
    await expect(new ServiceReadinessController(readiness).ready()).rejects.toMatchObject({
      status: 503,
    });
  });
  it("recovers after a failed dependency", async () => {
    const db = {
      $queryRaw: vi
        .fn()
        .mockRejectedValueOnce(new Error("offline"))
        .mockResolvedValue([{ value: 1 }]),
    };
    const readiness = new ServiceReadiness(db as never, new ConfigService({}));
    expect((await readiness.snapshot()).status).toBe("not_ready");
    expect((await readiness.snapshot()).status).toBe("ok");
  });
  it("shares an in-flight probe instead of accumulating database work", async () => {
    let finish!: () => void;
    const db = {
      $queryRaw: vi.fn(
        () =>
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
      ),
    };
    const readiness = new ServiceReadiness(db as never, new ConfigService({}));
    const work = Promise.all([readiness.snapshot(), readiness.snapshot(), readiness.snapshot()]);
    await Promise.resolve();
    expect(db.$queryRaw).toHaveBeenCalledTimes(1);
    finish();
    expect((await work).every((result) => result.status === "ok")).toBe(true);
  });
  it("bounds the response while retaining one outstanding probe", async () => {
    vi.useFakeTimers();
    try {
      let finish!: () => void;
      const db = {
        $queryRaw: vi.fn(
          () =>
            new Promise<void>((resolve) => {
              finish = resolve;
            }),
        ),
      };
      const readiness = new ServiceReadiness(
        db as never,
        new ConfigService({ TRIXUS_READINESS_TIMEOUT_MS: "100" }),
      );
      const first = readiness.snapshot();
      await vi.advanceTimersByTimeAsync(101);
      expect((await first).status).toBe("not_ready");
      const second = readiness.snapshot();
      await vi.advanceTimersByTimeAsync(101);
      expect((await second).status).toBe("not_ready");
      expect(db.$queryRaw).toHaveBeenCalledTimes(1);
      finish();
      await Promise.resolve();
    } finally {
      vi.useRealTimers();
    }
  });
});
