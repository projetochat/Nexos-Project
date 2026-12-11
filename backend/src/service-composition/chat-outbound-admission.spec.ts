import { Test } from "@nestjs/testing";
import { ConfigService } from "@nestjs/config";
import { afterEach, expect, it, vi } from "vitest";
import { ChatOutboundModule, CHAT_OUTBOUND_ADMISSION } from "./chat-outbound.module";
import { MessagingOutboundWorker } from "../messaging/messaging-outbound.worker";
import { MessagingOutboundService } from "../messaging/messaging-outbound.service";
import { PrismaService } from "../prisma/prisma.service";
import { RedisConnectionFactory } from "../queue/messaging-outbound.queue";
import { OutboxDispatcherService } from "../queue/outbox-dispatcher.service";
import { OutboxPollerService } from "../queue/outbox-poller.service";
afterEach(() => vi.unstubAllEnvs());
it("rejects a prepared composition without its required registration", async () => {
  await expect(
    Test.createTestingModule({ imports: [ChatOutboundModule] }).compile(),
  ).rejects.toThrow();
});
it("installs a denied default in both worker and poller before hooks", async () => {
  vi.stubEnv("TRIXUS_CHAT_OUTBOUND_ENABLED", "true");
  const dynamic = ChatOutboundModule.register();
  const connect = vi.fn();
  const dispatchPending = vi.fn();
  const app = await Test.createTestingModule({
    imports: [
      {
        ...dynamic,
        imports: [],
        providers: [
          ...(dynamic.providers ?? []),
          { provide: ConfigService, useValue: { get: () => undefined } },
          { provide: PrismaService, useValue: {} },
          {
            provide: RedisConnectionFactory,
            useValue: { enabled: () => true, createConnection: connect },
          },
          { provide: MessagingOutboundService, useValue: {} },
          { provide: OutboxDispatcherService, useValue: { dispatchPending } },
        ],
      },
    ],
  }).compile();
  try {
    await app.init();
    expect(app.get(CHAT_OUTBOUND_ADMISSION).canStartWork()).toBe(false);
    await app.get(OutboxPollerService)["tick"]();
    app.get(MessagingOutboundWorker).onApplicationBootstrap();
    expect(connect).not.toHaveBeenCalled();
    expect(dispatchPending).not.toHaveBeenCalled();
  } finally {
    await app.close();
  }
});
