import { Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { RealtimeModule } from "../realtime/realtime.module";
import { RealtimeEventBridgeController } from "../realtime/realtime-event-bridge.controller";
import { TicketEventBridgeController } from "../messaging/ticket-event-bridge.controller";
@Module({
  imports: [PrismaModule, RealtimeModule],
  controllers: [RealtimeEventBridgeController, TicketEventBridgeController],
  providers: [],
})
export class RealtimeTransportModule {}
