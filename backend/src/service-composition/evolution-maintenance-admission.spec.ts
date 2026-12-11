import type { ClassProvider, ValueProvider } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { afterEach, expect, it, vi } from "vitest";
import {
  EvolutionMaintenanceModule,
  EVOLUTION_MAINTENANCE_ADMISSION,
} from "./evolution-maintenance.module";
import { EvolutionStartupService } from "../messaging/evolution/evolution-startup.service";
import { MessagingConnectionsService } from "../messaging/messaging-connections.service";
afterEach(() => vi.unstubAllEnvs());
it("rejects unregistered prepared module", async () => {
  await expect(
    NestFactory.createApplicationContext(EvolutionMaintenanceModule, {
      logger: false,
      abortOnError: false,
    }),
  ).rejects.toThrow();
});
it("requires token and default denies lifecycle with only mocked connection service", async () => {
  vi.stubEnv("TRIXUS_EVOLUTION_RECONCILIATION_ENABLED", "true");
  const dynamic = EvolutionMaintenanceModule.register();
  const providers = dynamic.providers as Array<ClassProvider & ValueProvider>;
  expect(providers.find((p) => p.provide === EVOLUTION_MAINTENANCE_ADMISSION).useValue()).toBe(
    false,
  );
  const ctor = providers.find((p) => p.provide === EvolutionStartupService).useClass;
  expect(
    Reflect.getMetadata("self:paramtypes", ctor).some(
      (p: { param: unknown }) => p.param === EVOLUTION_MAINTENANCE_ADMISSION,
    ),
  ).toBe(true);
  const reconcileConnectedWebhooks = vi.fn();
  const app = await NestFactory.createApplicationContext(
    {
      ...dynamic,
      imports: [],
      providers: [
        ...providers,
        { provide: MessagingConnectionsService, useValue: { reconcileConnectedWebhooks } },
      ],
    },
    { logger: false, abortOnError: false },
  );
  await app.close();
  expect(reconcileConnectedWebhooks).not.toHaveBeenCalled();
});
