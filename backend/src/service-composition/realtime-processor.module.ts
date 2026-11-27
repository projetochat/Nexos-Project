import { Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { RealtimeIntentDispatcher } from "../realtime/realtime-intent.dispatcher";
import { RealtimeIntentWorker } from "../realtime/realtime-intent.worker";
@Module({
  imports: [PrismaModule],
  controllers: [],
  providers: [RealtimeIntentDispatcher, RealtimeIntentWorker],
})
export class RealtimeProcessorModule {}
