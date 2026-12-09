import { AttachmentSecurityScanner } from "../tickets/attachment-security-scanner";
import { Module } from "@nestjs/common";
import { AccessValidationModule } from "../auth/access-validation.module";
import { PrismaModule } from "../prisma/prisma.module";
import { PlanEntitlementService } from "../platform/plan-entitlement.service";
import { TenantFeatureGuard } from "../platform/tenant-feature.guard";
import { TelemetryController } from "./telemetry.controller";
import { TelemetryService } from "./telemetry.service";
import { TelemetryCatalog } from "./telemetry-catalog";
import { GetrakCredentialsService } from "./getrak-credentials.service";
import { GetrakIntegrationService } from "./getrak-integration.service";
import { SsxCredentialsService } from "./ssx-credentials.service";
import { SsxIntegrationService } from "./ssx-integration.service";
@Module({
  imports: [AccessValidationModule, PrismaModule],
  controllers: [TelemetryController],
  providers: [
    AttachmentSecurityScanner,
    TelemetryService,
    TelemetryCatalog,
    PlanEntitlementService,
    TenantFeatureGuard,
    GetrakCredentialsService,
    GetrakIntegrationService,
    SsxCredentialsService,
    SsxIntegrationService,
  ],
})
export class TelemetryModule {}
