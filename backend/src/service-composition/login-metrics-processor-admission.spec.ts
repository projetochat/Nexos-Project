import type { ClassProvider, ValueProvider } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { ConfigService } from "@nestjs/config";
import { afterEach, expect, it, vi } from "vitest";
import {
  LoginMetricsProcessorModule,
  LOGIN_METRICS_ADMISSION,
} from "./login-metrics-processor.module";
import { LoginMetricsDispatcher } from "../login-metrics/login-metrics.dispatcher";
import { PrismaService } from "../prisma/prisma.service";
afterEach(() => vi.unstubAllEnvs());
it("rejects missing registration", async () => {
  await expect(
    NestFactory.createApplicationContext(LoginMetricsProcessorModule, {
      logger: false,
      abortOnError: false,
    }),
  ).rejects.toThrow();
});
it("requires token and default denies lifecycle before reading configuration or database", async () => {
  vi.stubEnv("TRIXUS_LOGIN_METRICS_PROCESSOR_ENABLED", "true");
  const dynamic = LoginMetricsProcessorModule.register();
  const providers = dynamic.providers as Array<ClassProvider & ValueProvider>;
  expect(providers.find((p) => p.provide === LOGIN_METRICS_ADMISSION).useValue()).toBe(false);
  const ctor = providers.find((p) => p.provide === LoginMetricsDispatcher).useClass;
  expect(
    Reflect.getMetadata("self:paramtypes", ctor).some(
      (p: { param: unknown }) => p.param === LOGIN_METRICS_ADMISSION,
    ),
  ).toBe(true);
  const get = vi.fn();
  const app = await NestFactory.createApplicationContext(
    {
      ...dynamic,
      imports: [],
      providers: [
        ...providers,
        { provide: PrismaService, useValue: {} },
        { provide: ConfigService, useValue: { get } },
      ],
    },
    { logger: false, abortOnError: false },
  );
  await app.close();
  expect(get).not.toHaveBeenCalled();
});
