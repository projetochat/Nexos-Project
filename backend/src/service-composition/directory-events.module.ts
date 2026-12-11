import { DynamicModule, Inject, Module, Injectable } from "@nestjs/common";
import { DirectoryEventOutboxWorker } from "../messaging/directory-event-outbox.worker";
import { DirectoryRemoteBridge } from "../directory/directory-remote-bridge";
import { PrismaModule } from "../prisma/prisma.module";
import { PrismaService } from "../prisma/prisma.service";
export const DIRECTORY_EVENTS_ADMISSION = Symbol("DIRECTORY_EVENTS_ADMISSION");
type Admission = () => boolean;
@Injectable()
class PreparedWorker extends DirectoryEventOutboxWorker {
  constructor(
    @Inject(PrismaService) prisma: PrismaService,
    @Inject(DirectoryRemoteBridge) bridge: DirectoryRemoteBridge,
    @Inject(DIRECTORY_EVENTS_ADMISSION) admission: Admission,
  ) {
    super(prisma, bridge, admission);
  }
}
@Module({})
export class DirectoryEventsModule {
  constructor(@Inject(DIRECTORY_EVENTS_ADMISSION) _admission: Admission) {}
  static register(admission: Admission = () => false): DynamicModule {
    return {
      module: DirectoryEventsModule,
      imports: [PrismaModule],
      providers: [
        { provide: DIRECTORY_EVENTS_ADMISSION, useValue: admission },
        { provide: DirectoryEventOutboxWorker, useClass: PreparedWorker },
        DirectoryRemoteBridge,
      ],
    };
  }
}
