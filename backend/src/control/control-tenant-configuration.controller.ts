import { Body, Controller, Get, Patch, Param, Inject, UseGuards, UseFilters } from "@nestjs/common";
import { strictDto } from "../common/dto-validation";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthenticatedUser } from "../auth/auth.types";
import { PlatformExceptionFilter } from "../platform/platform-exception.filter";
import { PlatformAuthGuard } from "../platform/platform-auth.guard";
import { RequirePlatformPermissions } from "../platform/platform-auth.decorator";
import { UpdateTenantDto, UpdateTenantConfigurationDto } from "../platform/platform.dto";
import { ControlTenantConfigurationService } from "./control-tenant-configuration.service";
/** Legacy configuration aliases plus an administrative metadata endpoint; separate composition only. */
@Controller("platform/tenants")
@UseGuards(JwtAuthGuard, PlatformAuthGuard)
@UseFilters(PlatformExceptionFilter)
export class ControlTenantConfigurationController {
  constructor(
    @Inject(ControlTenantConfigurationService)
    private readonly configuration: ControlTenantConfigurationService,
  ) {}
  @Get(":id/configuration")
  @RequirePlatformPermissions("platform.tenants.read")
  read(@Param("id") id: string) {
    return this.configuration.tenantConfiguration(id);
  }
  @Patch(":id/configuration")
  @RequirePlatformPermissions("platform.tenants.update")
  update(
    @Param("id") id: string,
    @Body(strictDto(UpdateTenantConfigurationDto)) dto: UpdateTenantConfigurationDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.configuration.updateTenantConfiguration(id, dto, actor);
  }
  @Patch(":id")
  @RequirePlatformPermissions("platform.tenants.update")
  metadata(
    @Param("id") id: string,
    @Body(strictDto(UpdateTenantDto)) dto: UpdateTenantDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.configuration.updateTenant(id, dto, actor);
  }
}
