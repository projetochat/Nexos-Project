import type { ClassProvider, ValueProvider } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { expect, it, vi, afterEach } from "vitest";
import { DirectoryEventsModule, DIRECTORY_EVENTS_ADMISSION } from "./directory-events.module";
import { DirectoryEventOutboxWorker } from "../messaging/directory-event-outbox.worker";
import { DirectoryRemoteBridge } from "../directory/directory-remote-bridge";
import { PrismaService } from "../prisma/prisma.service";
afterEach(() => vi.unstubAllEnvs());
it("fails startup when the prepared module is not registered", async () => {
  await expect(
    NestFactory.createApplicationContext(DirectoryEventsModule, {
      logger: false,
      abortOnError: false,
    }),
  ).rejects.toThrow();
});
it("requires its token and composes default-denied with mocked dependencies only", async () => {
  vi.stubEnv("TRIXUS_DIRECTORY_EVENT_WORKER_ENABLED", "true");
  const dynamic = DirectoryEventsModule.register();
  const providers = dynamic.providers as Array<ClassProvider & ValueProvider>;
  expect(providers.find((p) => p.provide === DIRECTORY_EVENTS_ADMISSION).useValue()).toBe(false);
  const ctor = providers.find((p) => p.provide === DirectoryEventOutboxWorker).useClass;
  expect(
    Reflect.getMetadata("self:paramtypes", ctor).some(
      (p: { param: unknown }) => p.param === DIRECTORY_EVENTS_ADMISSION,
    ),
  ).toBe(true);
  const findMany = vi.fn();
  const app = await NestFactory.createApplicationContext(
    {
      ...dynamic,
      imports: [],
      providers: [
        ...providers.filter((p) => p !== DirectoryRemoteBridge),
        { provide: PrismaService, useValue: { outboxEvent: { findMany } } },
        { provide: DirectoryRemoteBridge, useValue: { deliverEvent: vi.fn() } },
      ],
    },
    { logger: false, abortOnError: false },
  );
  await app.get(DirectoryEventOutboxWorker).processPending();
  await app.close();
  expect(findMany).not.toHaveBeenCalled();
});
