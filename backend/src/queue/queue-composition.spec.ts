import "reflect-metadata";
import { describe, it, expect, vi } from "vitest";
import { ConfigModule } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import { QueueProducerModule } from "./queue-producer.module";
import { QueueModule } from "./queue.module";
import { OutboxPollerService } from "./outbox-poller.service";
import { OutboxDispatcherService } from "./outbox-dispatcher.service";
import { MessagingOutboundQueue, RedisConnectionFactory } from "./messaging-outbound.queue";
import { PrismaService } from "../prisma/prisma.service";

describe("selective queue composition", () => {
  it.each([
    ["producer", QueueProducerModule, false],
    ["legacy", QueueModule, true],
  ] as const)("keeps %s ownership explicit", async (_label, composition, hasPoller) => {
    const prisma = { outboxEvent: { findMany: vi.fn() } };
    const module = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }), composition],
    })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .compile();
    try {
      expect(module.get(MessagingOutboundQueue)).toBeInstanceOf(MessagingOutboundQueue);
      expect(module.get(RedisConnectionFactory)).toBeInstanceOf(RedisConnectionFactory);
      expect(module.get(OutboxDispatcherService)).toBeInstanceOf(OutboxDispatcherService);
      if (hasPoller) expect(module.get(OutboxPollerService)).toBeInstanceOf(OutboxPollerService);
      else expect(() => module.get(OutboxPollerService)).toThrow();
      expect(prisma.outboxEvent.findMany).not.toHaveBeenCalled();
    } finally {
      await module.close();
    }
  });
});
