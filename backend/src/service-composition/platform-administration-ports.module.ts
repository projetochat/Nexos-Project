import { Module } from "@nestjs/common";
import { AuthCoreModule } from "../auth/auth-core.module";
import { PrismaModule } from "../prisma/prisma.module";
import { QueueProducerModule } from "../queue/queue-producer.module";
import { RealtimeProducerModule } from "../realtime/realtime-producer.module";
import { EmailModule } from "../email/email.module";
import { StorageModule } from "../tickets/storage/storage.module";
import { LocationsService } from "../locations/locations.service";
import { PlatformService } from "../platform/platform.service";
import { PlatformAuditService } from "../platform/platform-audit.service";
import { PlanEntitlementService } from "../platform/plan-entitlement.service";
import { CampaignDispatchQueue } from "../campaigns/campaign-dispatch.queue";
import { ControlEntitlementsService } from "../control/control-entitlements.service";
import { ControlTenantsService } from "../control/control-tenants.service";
// Existing administration operations, with passive ports only; no legacy module/controllers/workers.
@Module({
  imports: [
    AuthCoreModule,
    PrismaModule,
    QueueProducerModule,
    RealtimeProducerModule,
    EmailModule,
    StorageModule,
  ],
  providers: [
    PlatformService,
    LocationsService,
    PlatformAuditService,
    PlanEntitlementService,
    CampaignDispatchQueue,
    ControlTenantsService,
    ControlEntitlementsService,
  ],
  exports: [PlatformService, PlatformAuditService, PlanEntitlementService],
})
export class PlatformAdministrationPortsModule {}
