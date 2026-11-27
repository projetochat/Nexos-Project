import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { PrismaModule } from "../prisma/prisma.module";
import { MessagingOutboundQueue, RedisConnectionFactory } from "./messaging-outbound.queue";
import { OutboxDispatcherService } from "./outbox-dispatcher.service";

/** Queue clients and explicit dispatch operations; importing this never starts polling. */
@Module({
  imports: [ConfigModule, PrismaModule],
  providers: [RedisConnectionFactory, MessagingOutboundQueue, OutboxDispatcherService],
  exports: [RedisConnectionFactory, MessagingOutboundQueue, OutboxDispatcherService],
})
export class QueueProducerModule {}
