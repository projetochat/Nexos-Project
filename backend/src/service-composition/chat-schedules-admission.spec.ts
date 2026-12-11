import type { ClassProvider, ValueProvider } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { ConfigService } from "@nestjs/config";
import { afterEach, expect, it, vi } from "vitest";
import { ChatSchedulesModule, CHAT_SCHEDULES_ADMISSION } from "./chat-schedules.module";
import { ScheduleExecutorService } from "../schedules/schedule-executor.service";
import { MessagingOutboundService } from "../messaging/messaging-outbound.service";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeService } from "../realtime/realtime.service";
afterEach(() => vi.unstubAllEnvs());
it("rejects raw prepared module without registration", async () => {
  await expect(
    NestFactory.createApplicationContext(ChatSchedulesModule, {
      logger: false,
      abortOnError: false,
    }),
  ).rejects.toThrow();
});
it("requires token and default-denies lifecycle with only mocked dependencies", async () => {
  vi.stubEnv("TRIXUS_SCHEDULE_PROCESSOR_ENABLED", "true");
  const dynamic = ChatSchedulesModule.register();
  const providers = dynamic.providers as Array<ClassProvider & ValueProvider>;
  expect(providers.find((p) => p.provide === CHAT_SCHEDULES_ADMISSION).useValue()).toBe(false);
  const ctor = providers.find((p) => p.provide === ScheduleExecutorService).useClass;
  expect(
    Reflect.getMetadata("self:paramtypes", ctor).some(
      (p: { param: unknown }) => p.param === CHAT_SCHEDULES_ADMISSION,
    ),
  ).toBe(true);
  const get = vi.fn();
  const prisma = { schedule: { findMany: vi.fn() } };
  const app = await NestFactory.createApplicationContext(
    {
      ...dynamic,
      imports: [],
      providers: [
        ...providers,
        { provide: PrismaService, useValue: prisma },
        { provide: ConfigService, useValue: { get } },
        { provide: RealtimeService, useValue: {} },
        { provide: MessagingOutboundService, useValue: {} },
      ],
    },
    { logger: false, abortOnError: false },
  );
  await app.close();
  expect(get).not.toHaveBeenCalled();
  expect(prisma.schedule.findMany).not.toHaveBeenCalled();
});
