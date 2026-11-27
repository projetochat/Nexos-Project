import { Global, Module } from "@nestjs/common";
import { LoginMetricsController } from "./login-metrics.controller";
import { LoginMetricsDispatcher } from "./login-metrics.dispatcher";
export { LoginMetricsController } from "./login-metrics.controller";
export { LoginMetricsDispatcher } from "./login-metrics.dispatcher";

@Global()
@Module({ controllers: [LoginMetricsController], providers: [LoginMetricsDispatcher] })
export class LoginMetricsModule {}
