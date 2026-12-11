import { PreparedOutboundWorker, PreparedOutboxPoller } from "./chat-owned-workers";
import { DynamicModule, Inject, Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ChatPortsModule } from "./chat-ports.module";
import {
  MessagingOutboundWorker,
  type OutboundAdmission,
} from "../messaging/messaging-outbound.worker";
import { MessagingOutboundService } from "../messaging/messaging-outbound.service";
import { PrismaService } from "../prisma/prisma.service";
import { RedisConnectionFactory } from "../queue/messaging-outbound.queue";
import { OutboxDispatcherService } from "../queue/outbox-dispatcher.service";
import { OutboxPollerService } from "../queue/outbox-poller.service";
export const CHAT_OUTBOUND_ADMISSION = Symbol("CHAT_OUTBOUND_ADMISSION");
const denied: OutboundAdmission = {
  canStartWork: () => false,
  onBlocked: () => () => undefined,
  block: () => undefined,
};
@Module({})
export class ChatOutboundModule {
  constructor(@Inject(CHAT_OUTBOUND_ADMISSION) _admission: OutboundAdmission) {}
  static register(admission: OutboundAdmission = denied): DynamicModule {
    return {
      module: ChatOutboundModule,
      imports: [ChatPortsModule],
      controllers: [],
      providers: [
        { provide: CHAT_OUTBOUND_ADMISSION, useValue: admission },
        {
          provide: MessagingOutboundWorker,
          inject: [
            ConfigService,
            PrismaService,
            RedisConnectionFactory,
            MessagingOutboundService,
            CHAT_OUTBOUND_ADMISSION,
          ],
          useFactory: (
            config: ConfigService,
            prisma: PrismaService,
            redis: RedisConnectionFactory,
            outbound: MessagingOutboundService,
            gate: OutboundAdmission,
          ) => new PreparedOutboundWorker(config, prisma, redis, outbound, gate),
        },
        {
          provide: OutboxPollerService,
          inject: [
            ConfigService,
            RedisConnectionFactory,
            OutboxDispatcherService,
            CHAT_OUTBOUND_ADMISSION,
          ],
          useFactory: (
            config: ConfigService,
            redis: RedisConnectionFactory,
            dispatcher: OutboxDispatcherService,
            gate: OutboundAdmission,
          ) => new PreparedOutboxPoller(config, redis, dispatcher, () => gate.canStartWork()),
        },
      ],
    };
  }
}
