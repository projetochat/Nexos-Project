import { strictDto } from "../common/dto-validation";
import { Body, Controller, Get, Inject, Param, Post, Query, UseGuards } from "@nestjs/common";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthenticatedUser } from "../auth/auth.types";
import { PlatformAuthGuard } from "../platform/platform-auth.guard";
import { RequirePlatformPermissions } from "../platform/platform-auth.decorator";
import { ControlTenantsService } from "./control-tenants.service";
import {
  ControlTenantQueryDto,
  ControlTenantStatusCommandDto,
  CreateControlTenantDto,
} from "./control-tenants.dto";
@Controller("platform/control/tenants")
@UseGuards(JwtAuthGuard, PlatformAuthGuard)
export class ControlTenantsController {
  constructor(@Inject(ControlTenantsService) private readonly tenants: ControlTenantsService) {}
  @Get()
  @RequirePlatformPermissions("platform.tenants.read")
  list(@Query(strictDto(ControlTenantQueryDto)) query: ControlTenantQueryDto) {
    return this.tenants.list(query.page, query.pageSize);
  }
  @Get(":id")
  @RequirePlatformPermissions("platform.tenants.read")
  detail(@Param("id") id: string) {
    return this.tenants.detail(id);
  }
  @Post()
  @RequirePlatformPermissions("platform.tenants.create", "platform.tenants.update")
  create(
    @Body(strictDto(CreateControlTenantDto)) dto: CreateControlTenantDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.tenants.create(dto, actor);
  }
  @Post(":id/suspend")
  @RequirePlatformPermissions("platform.tenants.suspend")
  suspend(
    @Param("id") id: string,
    @Body(strictDto(ControlTenantStatusCommandDto)) dto: ControlTenantStatusCommandDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.tenants.transition(id, { ...dto, status: "SUSPENDED" }, actor);
  }
  @Post(":id/reactivate")
  @RequirePlatformPermissions("platform.tenants.update")
  reactivate(
    @Param("id") id: string,
    @Body(strictDto(ControlTenantStatusCommandDto)) dto: ControlTenantStatusCommandDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.tenants.transition(id, { ...dto, status: "ACTIVE" }, actor);
  }
  @Post(":id/terminate")
  @RequirePlatformPermissions("platform.tenants.terminate")
  terminate(
    @Param("id") id: string,
    @Body(strictDto(ControlTenantStatusCommandDto)) dto: ControlTenantStatusCommandDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.tenants.transition(id, { ...dto, status: "TERMINATED" }, actor);
  }
}
