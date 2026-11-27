import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseFilters,
  UseGuards,
} from "@nestjs/common";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthenticatedUser } from "../auth/auth.types";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { PlatformAuthGuard } from "./platform-auth.guard";
import { RequirePlatformPermissions } from "./platform-auth.decorator";
import { PlatformService } from "./platform.service";
import { PlatformExceptionFilter } from "./platform-exception.filter";
import {
  CancelSubscriptionDto,
  ChangePlatformPasswordDto,
  CreatePlatformClientDto,
  CreateInvoiceDto,
  CreatePlanDto,
  CreateSubscriptionDto,
  InvoiceStatusDto,
  UpdateInvoiceDto,
  PlatformListQueryDto,
  PlatformDashboardQueryDto,
  ReasonDto,
  StartImpersonationHandoffDto,
  StartImpersonationDto,
  UpdatePlanDto,
  UpdatePlatformClientDto,
  UpdatePlatformSettingsDto,
  UpdateSubscriptionDto,
  UpdateTenantAdministratorCredentialsDto,
  UpdateTenantConfigurationDto,
  UpdatePlatformDashboardConfigurationDto,
} from "./platform.dto";

@Controller("platform")
@UseGuards(JwtAuthGuard, PlatformAuthGuard)
@UseFilters(PlatformExceptionFilter)
export class PlatformIdentityController {
  constructor(@Inject(PlatformService) private readonly platform: PlatformService) {}

  @Patch("me/password")
  changeOwnPassword(
    @Body() dto: ChangePlatformPasswordDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.platform.changeOwnPassword(dto, current);
  }

  @Patch("tenants/:id/administrator-credentials")
  @RequirePlatformPermissions("platform.tenants.update")
  updateTenantAdministratorCredentials(
    @Param("id") id: string,
    @Body() dto: UpdateTenantAdministratorCredentialsDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.platform.updateTenantAdministratorCredentials(id, dto, current);
  }

  @Post("impersonation/start")
  @RequirePlatformPermissions("platform.impersonation.start")
  startImpersonation(
    @Body() dto: StartImpersonationDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.platform.startImpersonation(dto, current);
  }

  @Post("impersonation/handoff")
  @RequirePlatformPermissions("platform.impersonation.start")
  startImpersonationHandoff(
    @Body() dto: StartImpersonationHandoffDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.platform.startImpersonationHandoff(dto, current);
  }

  @Post("impersonation/:id/stop")
  @RequirePlatformPermissions("platform.impersonation.stop")
  stopImpersonation(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.platform.stopImpersonation(id, current);
  }

  @Get("impersonation/current")
  @RequirePlatformPermissions("platform.impersonation.start")
  currentImpersonation(@CurrentUser() current: AuthenticatedUser) {
    return this.platform.currentImpersonation(current);
  }
}
