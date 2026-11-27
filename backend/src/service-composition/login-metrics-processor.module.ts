import { Module, Injectable } from "@nestjs/common";
import { LoginMetricsDispatcher } from "../login-metrics/login-metrics.dispatcher";

import { PrismaModule } from "../prisma/prisma.module";
@Injectable()
class PreparedWorker extends LoginMetricsDispatcher {
  override async onModuleInit() {
    if (process.env.TRIXUS_LOGIN_METRICS_PROCESSOR_ENABLED === "true") await super.onModuleInit();
  }
}
@Module({
  imports: [PrismaModule],
  providers: [{ provide: LoginMetricsDispatcher, useClass: PreparedWorker }],
})
export class LoginMetricsProcessorModule {}
