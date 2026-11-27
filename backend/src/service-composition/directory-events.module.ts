import { Module, Injectable } from "@nestjs/common";
import { DirectoryEventOutboxWorker } from "../messaging/directory-event-outbox.worker";
import { DirectoryRemoteBridge } from "../directory/directory-remote-bridge";
import { PrismaModule } from "../prisma/prisma.module";
@Injectable()
class PreparedWorker extends DirectoryEventOutboxWorker {
  override async onApplicationBootstrap() {
    if (process.env.TRIXUS_DIRECTORY_EVENT_WORKER_ENABLED === "true")
      await super.onApplicationBootstrap();
  }
}
@Module({
  imports: [PrismaModule],
  providers: [
    { provide: DirectoryEventOutboxWorker, useClass: PreparedWorker },
    DirectoryRemoteBridge,
  ],
})
export class DirectoryEventsModule {}
