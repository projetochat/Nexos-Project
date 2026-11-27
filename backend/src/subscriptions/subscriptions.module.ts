import { Module } from "@nestjs/common";
import { AccessValidationModule } from "../auth/access-validation.module";
import { PrismaModule } from "../prisma/prisma.module";
import { LivenessModule } from "../health/liveness.module";
import { PlanEntitlementService } from "../platform/plan-entitlement.service";
import { TenantFeatureGuard } from "../platform/tenant-feature.guard";
import { SubscriptionsController } from "./subscriptions.controller";
import { SubscriptionsService } from "./subscriptions.service";

@Module({
  imports: [AccessValidationModule, PrismaModule, LivenessModule],
  controllers: [SubscriptionsController],
  providers: [SubscriptionsService, PlanEntitlementService, TenantFeatureGuard],
})
export class SubscriptionsModule {}
