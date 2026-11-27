import { FinancialLedgerController } from "./financial-ledger.controller";
import { FinancialLedgerService } from "./financial-ledger.service";
import { PlatformAdministrationPortsModule } from "../service-composition/platform-administration-ports.module";
import { PlatformAdministrationController } from "../platform/platform-administration.controller";
import { ProductCatalogController } from "../platform/product-catalog.controller";
import { ProductCatalogService } from "../platform/product-catalog.service";
import { RootCustomerLinkController } from "../platform/root-customer-link.controller";
import { RootCustomerLinkService } from "../platform/root-customer-link.service";
import { PlatformProductMembershipController } from "../platform/product-membership-license.controller";
import { ProductMembershipLicenseService } from "../platform/product-membership-license.service";
import { ControlLegacyImportController } from "../control/control-legacy-import.controller";
import { ControlLegacyImportService } from "../control/control-legacy-import.service";
import { ControlTenantConfigurationController } from "./control-tenant-configuration.controller";
import { ControlTenantConfigurationService } from "./control-tenant-configuration.service";
import { PlatformAuditService } from "../platform/platform-audit.service";
import { ControlReconciliationController } from "./control-reconciliation.controller";
import { ControlReconciliationService } from "./control-reconciliation.service";
import { ControlCapabilitiesController } from "./control-capabilities.controller";
import { ControlTenantsController } from "./control-tenants.controller";
import { ControlTenantsService } from "./control-tenants.service";
import { RootTenantRegistryController } from "../platform/root-tenant-registry.controller";
import { RootTenantRegistryService } from "../platform/root-tenant-registry.service";
import { Module } from "@nestjs/common";
import { AuthCoreModule } from "../auth/auth-core.module";
import { PrismaModule } from "../prisma/prisma.module";
import { LivenessModule } from "../health/liveness.module";
import { PlanEntitlementService } from "../platform/plan-entitlement.service";
import { TenantEntitlementsController } from "./tenant-entitlements.controller";
import { ControlEntitlementsController } from "./control-entitlements.controller";
import { ControlEntitlementsService } from "./control-entitlements.service";

@Module({
  imports: [AuthCoreModule, PrismaModule, LivenessModule, PlatformAdministrationPortsModule],
  controllers: [
    FinancialLedgerController,
    PlatformAdministrationController,
    ProductCatalogController,
    RootCustomerLinkController,
    PlatformProductMembershipController,
    ControlLegacyImportController,
    ControlTenantConfigurationController,
    ControlReconciliationController,
    ControlEntitlementsController,
    TenantEntitlementsController,
    ControlTenantsController,
    ControlCapabilitiesController,
    RootTenantRegistryController,
  ],
  providers: [
    FinancialLedgerService,
    ProductCatalogService,
    RootCustomerLinkService,
    ProductMembershipLicenseService,
    ControlLegacyImportService,
    ControlTenantConfigurationService,
    PlatformAuditService,
    ControlReconciliationService,
    ControlEntitlementsService,
    PlanEntitlementService,
    ControlTenantsService,
    RootTenantRegistryService,
  ],
})
export class ControlModule {}
