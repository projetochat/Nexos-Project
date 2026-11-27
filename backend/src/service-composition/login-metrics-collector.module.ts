import { LivenessModule } from "../health/liveness.module";
import { Module } from "@nestjs/common";
import { LoginMetricsController } from "../login-metrics/login-metrics.controller";
import { PrismaModule } from "../prisma/prisma.module";
@Module({ imports: [LivenessModule, PrismaModule], controllers: [LoginMetricsController] })
export class LoginMetricsCollectorModule {}
