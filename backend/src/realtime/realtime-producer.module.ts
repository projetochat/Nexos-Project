import { EventLedgerReadiness } from "../processing/subscriber-checkpoint";
import { Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { RealtimePublisher } from "./realtime.publisher";
import { RealtimeService } from "./realtime.service";
import { RealtimeIntentProducer } from "./realtime-intent.producer";
/** Existing publisher ABI, new passive prepared transport. Legacy RealtimeModule remains unchanged. */
@Module({
  imports: [PrismaModule],
  providers: [
    EventLedgerReadiness,
    RealtimeIntentProducer,
    { provide: RealtimeService, useExisting: RealtimeIntentProducer },
    RealtimePublisher,
  ],
  exports: [RealtimePublisher, RealtimeIntentProducer, RealtimeService],
})
export class RealtimeProducerModule {}
