import { Test } from "@nestjs/testing";
import { ConfigService } from "@nestjs/config";
import { afterEach, expect, it, vi } from "vitest";
import {
  CampaignsProcessorModule,
  CAMPAIGNS_PROCESSOR_ADMISSION,
} from "./campaigns-processor.module";
import { CampaignsService } from "../campaigns/campaigns.service";
import { CampaignDispatchQueue } from "../campaigns/campaign-dispatch.queue";
import { RedisConnectionFactory } from "../queue/messaging-outbound.queue";
import { PlanEntitlementService } from "../platform/plan-entitlement.service";
import { MessagingMediaStorageService } from "../messaging/media/messaging-media-storage.service";
afterEach(() => vi.unstubAllEnvs());
it("rejects a prepared campaign composition without registration", async () => {
  await expect(
    Test.createTestingModule({ imports: [CampaignsProcessorModule] }).compile(),
  ).rejects.toThrow();
});
it("defaults denied before campaign recovery and consumer creation", async () => {
  vi.stubEnv("TRIXUS_CAMPAIGNS_PROCESSOR_ENABLED", "true");
  const dynamic = CampaignsProcessorModule.register();
  const recover = vi.fn(),
    connect = vi.fn();
  const app = await Test.createTestingModule({
    imports: [
      {
        ...dynamic,
        imports: [],
        providers: [
          ...(dynamic.providers ?? []),
          { provide: ConfigService, useValue: { get: () => undefined } },
          {
            provide: RedisConnectionFactory,
            useValue: { enabled: () => true, createConnection: connect },
          },
          { provide: CampaignsService, useValue: { recoverStaleRecipients: recover } },
          { provide: CampaignDispatchQueue, useValue: {} },
          { provide: PlanEntitlementService, useValue: {} },
          { provide: MessagingMediaStorageService, useValue: {} },
        ],
      },
    ],
  }).compile();
  try {
    await app.init();
    expect(app.get(CAMPAIGNS_PROCESSOR_ADMISSION).canStartWork()).toBe(false);
    expect(recover).not.toHaveBeenCalled();
    expect(connect).not.toHaveBeenCalled();
  } finally {
    await app.close();
  }
});
