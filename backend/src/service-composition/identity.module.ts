import { UsersController } from "../users/users.controller";
import { RolesController } from "../roles/roles.controller";
import { ProductMembershipController } from "../users/product-membership.controller";
import { ProductMembershipLicenseService } from "../platform/product-membership-license.service";
import { PlatformIdentityController } from "../platform/platform-identity.controller";
import { ImpersonationHandoffController } from "../platform/impersonation-handoff.controller";
import { PlatformAdministrationPortsModule } from "./platform-administration-ports.module";
import { RealtimeProducerModule } from "../realtime/realtime-producer.module";
import { Module } from "@nestjs/common";
import { AuthCoreModule } from "../auth/auth-core.module";
import { AuthController } from "../auth/auth.controller";
import { PlatformOperationalContextController } from "../auth/platform-operational-context.controller";
import { PrismaModule } from "../prisma/prisma.module";
import { LivenessModule } from "../health/liveness.module";

@Module({
  imports: [
    AuthCoreModule,
    PrismaModule,
    LivenessModule,
    RealtimeProducerModule,
    PlatformAdministrationPortsModule,
  ],
  controllers: [
    AuthController,
    PlatformOperationalContextController,
    UsersController,
    RolesController,
    ProductMembershipController,
    PlatformIdentityController,
    ImpersonationHandoffController,
  ],
  providers: [ProductMembershipLicenseService],
})
export class IdentityModule {}
