import type { ClassProvider, ValueProvider } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { afterEach, expect, it, vi } from "vitest";
import { RealtimeProcessorModule, REALTIME_PROCESSOR_ADMISSION } from "./realtime-processor.module";
import { RealtimeIntentDispatcher } from "../realtime/realtime-intent.dispatcher";
import { RealtimeIntentWorker } from "../realtime/realtime-intent.worker";
afterEach(() => vi.unstubAllEnvs());
it("rejects startup without prepared registration", async () => {
  await expect(
    NestFactory.createApplicationContext(RealtimeProcessorModule, {
      logger: false,
      abortOnError: false,
    }),
  ).rejects.toThrow();
});
it("requires admission token and default-denies real Nest lifecycle with mock dispatcher", async () => {
  vi.stubEnv("TRIXUS_REALTIME_INTENT_PROCESSOR_ENABLED", "true");
  const dynamic = RealtimeProcessorModule.register();
  const providers = dynamic.providers as Array<ClassProvider & ValueProvider>;
  expect(providers.find((p) => p.provide === REALTIME_PROCESSOR_ADMISSION).useValue()).toBe(false);
  const ctor = providers.find((p) => p.provide === RealtimeIntentWorker).useClass;
  expect(
    Reflect.getMetadata("self:paramtypes", ctor).some(
      (p: { param: unknown }) => p.param === REALTIME_PROCESSOR_ADMISSION,
    ),
  ).toBe(true);
  const dispatcher = { processPending: vi.fn().mockResolvedValue(undefined) };
  const app = await NestFactory.createApplicationContext(
    {
      ...dynamic,
      imports: [],
      providers: [
        ...providers.filter((p) => p !== RealtimeIntentDispatcher),
        { provide: RealtimeIntentDispatcher, useValue: dispatcher },
      ],
    },
    { logger: false, abortOnError: false },
  );
  await app.close();
  expect(dispatcher.processPending).not.toHaveBeenCalled();
});
