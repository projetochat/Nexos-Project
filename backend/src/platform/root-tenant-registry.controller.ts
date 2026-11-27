import { Body, Controller, Get, Inject, Put, UseFilters, UseGuards } from "@nestjs/common";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthenticatedUser } from "../auth/auth.types";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { PlatformAuthGuard } from "./platform-auth.guard";
import {
  AllowPlatformSettingsSectionRead,
  RequirePlatformPermissions,
} from "./platform-auth.decorator";
import { PlatformExceptionFilter } from "./platform-exception.filter";
import { RootTenantRegistryService, SaveRootTenantDto } from "./root-tenant-registry.service";
@Controller("platform/root-tenant")
@UseGuards(JwtAuthGuard, PlatformAuthGuard)
@UseFilters(PlatformExceptionFilter)
export class RootTenantRegistryController {
  constructor(
    @Inject(RootTenantRegistryService) private readonly registry: RootTenantRegistryService,
  ) {}
  @Get()
  @AllowPlatformSettingsSectionRead()
  @RequirePlatformPermissions("platform.settings.read")
  read(@CurrentUser() actor: AuthenticatedUser) {
    return this.registry.read(actor);
  }
  @Put() @RequirePlatformPermissions("platform.settings.update") save(
    @Body() dto: SaveRootTenantDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.registry.save(dto, actor);
  }
}
