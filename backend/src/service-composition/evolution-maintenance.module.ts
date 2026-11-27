import { Module, Injectable } from "@nestjs/common";
import { EvolutionStartupService } from "../messaging/evolution/evolution-startup.service";

import { ChatPortsModule } from "./chat-ports.module";
@Injectable()
class PreparedWorker extends EvolutionStartupService {
  override async onModuleInit() {
    if (process.env.TRIXUS_EVOLUTION_RECONCILIATION_ENABLED === "true") await super.onModuleInit();
  }
}
@Module({
  imports: [ChatPortsModule],
  providers: [{ provide: EvolutionStartupService, useClass: PreparedWorker }],
})
export class EvolutionMaintenanceModule {}
