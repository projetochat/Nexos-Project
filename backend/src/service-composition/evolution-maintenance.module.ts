import { DynamicModule, Inject, Module, Injectable } from "@nestjs/common";
import { EvolutionStartupService } from "../messaging/evolution/evolution-startup.service";
import { MessagingConnectionsService } from "../messaging/messaging-connections.service";
import { ChatPortsModule } from "./chat-ports.module";
export const EVOLUTION_MAINTENANCE_ADMISSION = Symbol("EVOLUTION_MAINTENANCE_ADMISSION");
type Admission = () => boolean;
@Injectable()
class PreparedWorker extends EvolutionStartupService {
  constructor(
    @Inject(MessagingConnectionsService) connections: MessagingConnectionsService,
    @Inject(EVOLUTION_MAINTENANCE_ADMISSION) admission: Admission,
  ) {
    super(connections, admission);
  }
  override async onModuleInit() {
    if (process.env.TRIXUS_EVOLUTION_RECONCILIATION_ENABLED === "true") await super.onModuleInit();
  }
}
@Module({})
export class EvolutionMaintenanceModule {
  constructor(@Inject(EVOLUTION_MAINTENANCE_ADMISSION) _admission: Admission) {}
  static register(admission: Admission = () => false): DynamicModule {
    return {
      module: EvolutionMaintenanceModule,
      imports: [ChatPortsModule],
      providers: [
        { provide: EVOLUTION_MAINTENANCE_ADMISSION, useValue: admission },
        { provide: EvolutionStartupService, useClass: PreparedWorker },
      ],
    };
  }
}
