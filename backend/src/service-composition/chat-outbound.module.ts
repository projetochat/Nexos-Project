import { PreparedOutboundWorker, PreparedOutboxPoller } from "./chat-owned-workers";
import { Module } from "@nestjs/common";
import { ChatPortsModule } from "./chat-ports.module";
import { MessagingOutboundWorker } from "../messaging/messaging-outbound.worker";
import { OutboxPollerService } from "../queue/outbox-poller.service";
@Module({
  imports: [ChatPortsModule],
  controllers: [],
  providers: [
    { provide: MessagingOutboundWorker, useClass: PreparedOutboundWorker },
    { provide: OutboxPollerService, useClass: PreparedOutboxPoller },
  ],
})
export class ChatOutboundModule {}
