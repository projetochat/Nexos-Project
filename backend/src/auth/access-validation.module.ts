import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { AccessSessionVerifier } from "./access-session-verifier";
import { JwtAuthGuard } from "./jwt-auth.guard";
import { PermissionsGuard } from "./permissions.guard";
import { PlatformAuthGuard } from "../platform/platform-auth.guard";

/** Read-only validation surface for domain APIs; does not include AuthService. */
@Module({
  imports: [JwtModule.register({})],
  providers: [AccessSessionVerifier, JwtAuthGuard, PermissionsGuard, PlatformAuthGuard],
  exports: [AccessSessionVerifier, JwtAuthGuard, PermissionsGuard, PlatformAuthGuard],
})
export class AccessValidationModule {}
