import { Module, Injectable } from "@nestjs/common";
import { DepartmentInactivityClosureService } from "../departments/department-inactivity-closure.service";

import { ChatPortsModule } from "./chat-ports.module";
@Injectable()
class PreparedWorker extends DepartmentInactivityClosureService {
  override async onApplicationBootstrap() {
    if (process.env.TRIXUS_INACTIVITY_PROCESSOR_ENABLED === "true")
      await super.onApplicationBootstrap();
  }
}
@Module({
  imports: [ChatPortsModule],
  providers: [{ provide: DepartmentInactivityClosureService, useClass: PreparedWorker }],
})
export class ChatInactivityModule {}
