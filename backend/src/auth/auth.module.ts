import { PlatformOperationalContextController } from "./platform-operational-context.controller";
import { Module } from "@nestjs/common";
import { AuthController } from "./auth.controller";
import { AuthSessionCleanupService } from "./auth-session-cleanup.service";
import { AuthCoreModule } from "./auth-core.module";

@Module({
  imports: [AuthCoreModule],
  controllers: [AuthController, PlatformOperationalContextController],
  providers: [AuthSessionCleanupService],
  exports: [AuthCoreModule],
})
export class AuthModule {}
