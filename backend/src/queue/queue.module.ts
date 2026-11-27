import { Module } from "@nestjs/common";
import { QueueProducerModule } from "./queue-producer.module";
import { OutboxPollerService } from "./outbox-poller.service";

/** Legacy composition retains its poller and reexports the same queue providers. */
@Module({
  imports: [QueueProducerModule],
  providers: [OutboxPollerService],
  exports: [QueueProducerModule],
})
export class QueueModule {}
