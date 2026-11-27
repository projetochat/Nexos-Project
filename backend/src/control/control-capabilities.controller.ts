import { Controller, Get, UseGuards } from "@nestjs/common";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthenticatedUser } from "../auth/auth.types";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { PlatformAuthGuard } from "../platform/platform-auth.guard";
import { RequirePlatformPermissions } from "../platform/platform-auth.decorator";
import { controlPolicyEnabled } from "./control-policy";
@Controller("platform/control")
@UseGuards(JwtAuthGuard, PlatformAuthGuard)
export class ControlCapabilitiesController {
  @Get("capabilities")
  @RequirePlatformPermissions("platform.tenants.read")
  capabilities(@CurrentUser() actor: AuthenticatedUser) {
    return {
      permissions: actor.platformPermissions ?? [],
      mutationsEnabled: controlPolicyEnabled(),
    };
  }
}
