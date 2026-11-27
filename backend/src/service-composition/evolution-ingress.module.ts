import { MetaWebhookController } from "../messaging/meta/meta-webhook.controller";
import { JwtModule } from "@nestjs/jwt";
import { Module } from "@nestjs/common";
import { ChatPortsModule } from "./chat-ports.module";
import { AccessValidationModule } from "../auth/access-validation.module";
import { EvolutionWebhookController } from "../messaging/evolution/evolution-webhook.controller";
@Module({
  imports: [ChatPortsModule, AccessValidationModule, JwtModule.register({})],
  controllers: [MetaWebhookController, EvolutionWebhookController],
  providers: [],
})
export class EvolutionIngressModule {}
