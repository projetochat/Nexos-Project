import { ProductMembershipController } from "./product-membership.controller";
import { ProductMembershipLicenseService } from "../platform/product-membership-license.service";
import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { PlatformModule } from "../platform/platform.module";
import { UsersController } from "./users.controller";
import { RealtimeModule } from "../realtime/realtime.module";

@Module({
  imports: [AuthModule, PlatformModule, RealtimeModule],
  providers: [ProductMembershipLicenseService],
  controllers: [UsersController, ProductMembershipController],
})
export class UsersModule {}
