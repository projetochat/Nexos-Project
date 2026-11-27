import { Controller, Inject, Post, UseGuards } from "@nestjs/common";
import { PlatformAuthGuard } from "../platform/platform-auth.guard";
import { RequirePlatformPermissions } from "../platform/platform-auth.decorator";
import { AuthService } from "./auth.service";
import type { AuthenticatedUser } from "./auth.types";
import { CurrentUser } from "./current-user.decorator";
import { JwtAuthGuard } from "./jwt-auth.guard";

@Controller("platform")
@UseGuards(JwtAuthGuard, PlatformAuthGuard)
export class PlatformOperationalContextController {
  constructor(@Inject(AuthService) private readonly auth: AuthService) {}

  @Post("operational-context")
  @RequirePlatformPermissions("platform.tenants.read")
  operationalContext(@CurrentUser() current: AuthenticatedUser) {
    return this.auth.operationalContext(current);
  }
}
