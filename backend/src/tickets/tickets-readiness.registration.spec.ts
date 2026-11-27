import { describe, it, expect, vi } from "vitest";
import { TicketsReadinessRegistration } from "./tickets-readiness.registration";

describe("tickets readiness dependencies", () => {
  it("requires shared Redis when realtime is enabled and reflects storage failure", async () => {
    const probes = new Map<string, () => Promise<boolean>>();
    const readiness = {
      register: (name: string, probe: () => Promise<boolean>) => probes.set(name, probe),
    };
    const storage = { readiness: vi.fn().mockResolvedValue({ ok: false }) };
    const realtime = {
      config: { enabled: true, redisAdapterEnabled: false },
      sharedAdapterReadiness: async () => true,
    };
    new TicketsReadinessRegistration(
      readiness as never,
      storage as never,
      realtime as never,
    ).onModuleInit();
    expect(await probes.get("storage")!()).toBe(false);
    expect(await probes.get("realtime")!()).toBe(false);
    realtime.config.redisAdapterEnabled = true;
    expect(await probes.get("realtime")!()).toBe(true);
    realtime.sharedAdapterReadiness = async () => false;
    expect(await probes.get("realtime")!()).toBe(false);
    realtime.config.enabled = false;
    expect(await probes.get("realtime")!()).toBe(true);
  });
});
