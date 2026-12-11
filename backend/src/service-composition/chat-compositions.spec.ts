import { ChatInactivityModule } from "./chat-inactivity.module";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Test } from "@nestjs/testing";
import { ConfigModule } from "@nestjs/config";
import { PrismaService } from "../prisma/prisma.service";
import { ChatApiModule } from "./chat.module";
import { CampaignsApiModule } from "./campaigns.module";
import { EvolutionIngressModule } from "./evolution-ingress.module";
import { RealtimeTransportModule } from "./realtime.module";
import { RealtimeProcessorModule } from "./realtime-processor.module";
import { ChatOutboundModule } from "./chat-outbound.module";
import { ChatMaintenanceModule } from "./chat-maintenance.module";
import { CampaignsProcessorModule } from "./campaigns-processor.module";
afterEach(() => vi.unstubAllEnvs());
describe("prepared Chat compositions", () => {
  it.each([
    ChatApiModule,
    ChatInactivityModule,
    CampaignsApiModule,
    EvolutionIngressModule,
    RealtimeTransportModule,
    RealtimeProcessorModule,
    ChatOutboundModule,
    ChatMaintenanceModule,
    CampaignsProcessorModule,
  ])("resolves %s and starts no consumers without explicit activation", async (domain) => {
    for (const key of [
      "TRIXUS_CHAT_OUTBOUND_ENABLED",
      "TRIXUS_INACTIVITY_PROCESSOR_ENABLED",
      "TRIXUS_CHAT_MAINTENANCE_ENABLED",
      "TRIXUS_CAMPAIGNS_PROCESSOR_ENABLED",
      "TRIXUS_REALTIME_INTENT_PROCESSOR_ENABLED",
      "TRIXUS_PENDING_STATUS_WORKER_ENABLED",
    ])
      vi.stubEnv(key, "false");
    vi.stubEnv("TRIXUS_REALTIME_ENABLED", "false");
    const module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        domain === ChatInactivityModule
          ? ChatInactivityModule.register()
          : domain === RealtimeProcessorModule
            ? RealtimeProcessorModule.register()
            : domain === ChatMaintenanceModule
              ? ChatMaintenanceModule.register()
              : domain === ChatOutboundModule
                ? ChatOutboundModule.register()
                : domain === CampaignsProcessorModule
                  ? CampaignsProcessorModule.register()
                  : domain,
      ],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .compile();
    try {
      await module.init();
      expect(module.get(domain)).toBeTruthy();
    } finally {
      await module.close();
    }
  });
});
