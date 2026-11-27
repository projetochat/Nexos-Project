import { ControlLegacyImportController } from "../control/control-legacy-import.controller";
import { ControlLegacyImportService } from "../control/control-legacy-import.service";
import { ControlReconciliationController } from "../control/control-reconciliation.controller";
import { ControlReconciliationService } from "../control/control-reconciliation.service";
import { ControlCapabilitiesController } from "../control/control-capabilities.controller";
import { ControlTenantsController } from "../control/control-tenants.controller";
import { ControlTenantsService } from "../control/control-tenants.service";
import { PlatformProductMembershipController } from "./product-membership-license.controller";
import { ProductMembershipLicenseService } from "./product-membership-license.service";
import { RootCustomerLinkController } from "./root-customer-link.controller";
import { RootCustomerLinkService } from "./root-customer-link.service";
import { RootTenantRegistryController } from "./root-tenant-registry.controller";
import { RootTenantRegistryService } from "./root-tenant-registry.service";
import { ProductCatalogController } from "./product-catalog.controller";
import { ProductCatalogService } from "./product-catalog.service";
import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { CampaignDispatchQueue } from "../campaigns/campaign-dispatch.queue";
import { EmailModule } from "../email/email.module";
import { PrismaModule } from "../prisma/prisma.module";
import { QueueModule } from "../queue/queue.module";
import { RealtimeModule } from "../realtime/realtime.module";
import { StorageModule } from "../tickets/storage/storage.module";
import { LocationsModule } from "../locations/locations.module";
import { PlatformAuthGuard } from "./platform-auth.guard";
import { PlatformAuditService } from "./platform-audit.service";
import { PlatformController, TenantEntitlementsController } from "./platform.controller";
import { ImpersonationHandoffController } from "./impersonation-handoff.controller";
import { PlanEntitlementService } from "./plan-entitlement.service";
import { PlatformService } from "./platform.service";
import { TenantFeatureGuard } from "./tenant-feature.guard";
import { ControlEntitlementsController } from "../control/control-entitlements.controller";
import { ControlEntitlementsService } from "../control/control-entitlements.service";

@Module({
  imports: [
    AuthModule,
    EmailModule,
    PrismaModule,
    QueueModule,
    RealtimeModule,
    StorageModule,
    LocationsModule,
  ],
  controllers: [
    ControlLegacyImportController,
    ControlReconciliationController,
    ControlEntitlementsController,
    ControlTenantsController,
    ControlCapabilitiesController,
    PlatformProductMembershipController,
    RootCustomerLinkController,
    RootTenantRegistryController,
    ProductCatalogController,
    PlatformController,
    TenantEntitlementsController,
    ImpersonationHandoffController,
  ],
  providers: [
    ControlLegacyImportService,
    ControlReconciliationService,
    ControlEntitlementsService,
    ControlTenantsService,
    ProductMembershipLicenseService,
    RootCustomerLinkService,
    RootTenantRegistryService,
    CampaignDispatchQueue,
    PlatformAuthGuard,
    PlatformAuditService,
    PlanEntitlementService,
    PlatformService,
    ProductCatalogService,
    TenantFeatureGuard,
  ],
  exports: [PlanEntitlementService, PlatformAuditService, TenantFeatureGuard],
})
export class PlatformModule {}
