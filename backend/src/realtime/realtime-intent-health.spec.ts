import { ConfigService } from "@nestjs/config";
import { expect, it, vi } from "vitest";
import { RealtimeIntentProducer } from "./realtime-intent.producer";

it("reports the prepared transport health without starting a gateway or inventing readiness", async () => {
  const producer = new RealtimeIntentProducer(
    {} as never,
    new ConfigService({
      TRIXUS_REALTIME_ENABLED: "true",
      TRIXUS_REALTIME_REDIS_ADAPTER_ENABLED: "true",
    }),
  );
  const readiness = vi.spyOn(producer, "sharedAdapterReadiness").mockResolvedValue(false);
  await expect(producer.health()).resolves.toEqual({
    enabled: true,
    status: "degraded",
    adapter: "redis_degraded",
  });
  readiness.mockResolvedValue(true);
  await expect(producer.health()).resolves.toEqual({
    enabled: true,
    status: "up",
    adapter: "redis",
  });
  const disabled = new RealtimeIntentProducer(
    {} as never,
    new ConfigService({ TRIXUS_REALTIME_ENABLED: "false" }),
  );
  const disabledProbe = vi.spyOn(disabled, "sharedAdapterReadiness");
  await expect(disabled.health()).resolves.toMatchObject({ enabled: false, status: "down" });
  expect(disabledProbe).not.toHaveBeenCalled();
});
