import type { ClassProvider, ValueProvider } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { afterEach, expect, it, vi } from "vitest";
import { TicketsProcessorModule, TICKETS_PROCESSOR_ADMISSION } from "./tickets-processor.module";
import { TicketProcessorsService } from "../tickets/ticket-processors.service";
import { TicketPortalEmailOutbox } from "../tickets/ticket-portal-email.outbox";
import { TicketEventOutbox } from "../tickets/ticket-event.outbox";
import { TicketAttachmentCleanupProcessor } from "../tickets/ticket-attachment-cleanup.processor";
import { TicketAttachmentRescanProcessor } from "../tickets/ticket-attachment-rescan.processor";
import { TicketFileReconciliationProcessor } from "../tickets/ticket-file-reconciliation.processor";
afterEach(() => vi.unstubAllEnvs());
it("rejects unregistered module", async () => {
  await expect(
    NestFactory.createApplicationContext(TicketsProcessorModule, {
      logger: false,
      abortOnError: false,
    }),
  ).rejects.toThrow();
});
it("requires token and denies real lifecycle with mocked processor dependencies", async () => {
  vi.stubEnv("TRIXUS_TICKETS_PROCESSORS_ENABLED", "true");
  const dynamic = TicketsProcessorModule.register();
  const providers = dynamic.providers as Array<ClassProvider & ValueProvider>;
  expect(providers.find((p) => p.provide === TICKETS_PROCESSOR_ADMISSION).useValue()).toBe(false);
  const prepared = providers.find((p) => p.provide === TicketProcessorsService);
  expect(
    Reflect.getMetadata("self:paramtypes", prepared.useClass).some(
      (p: { param: unknown }) => p.param === TICKETS_PROCESSOR_ADMISSION,
    ),
  ).toBe(true);
  const jobs = [
    TicketPortalEmailOutbox,
    TicketEventOutbox,
    TicketAttachmentCleanupProcessor,
    TicketAttachmentRescanProcessor,
    TicketFileReconciliationProcessor,
  ].map((token) => ({ provide: token, useValue: { processPending: vi.fn() } }));
  const app = await NestFactory.createApplicationContext(
    {
      ...dynamic,
      imports: [],
      providers: [
        providers.find((p) => p.provide === TICKETS_PROCESSOR_ADMISSION),
        prepared,
        ...jobs,
      ],
    },
    { logger: false, abortOnError: false },
  );
  await app.get(TicketProcessorsService).processPending();
  await app.close();
  for (const job of jobs) expect(job.useValue.processPending).not.toHaveBeenCalled();
});
