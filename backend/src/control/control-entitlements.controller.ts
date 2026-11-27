import { strictDto } from "../common/dto-validation";
import { Body, Controller, Get, Inject, Param, Post, Put, UseGuards } from "@nestjs/common";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthenticatedUser } from "../auth/auth.types";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { PlatformAuthGuard } from "../platform/platform-auth.guard";
import { RequirePlatformPermissions } from "../platform/platform-auth.decorator";
import {
  ControlEntitlementsService,
  SaveControlEntitlementsDto,
} from "./control-entitlements.service";

@Controller("platform/control/tenants/:tenantId/entitlements")
@UseGuards(JwtAuthGuard, PlatformAuthGuard)
export class ControlEntitlementsController {
  constructor(
    @Inject(ControlEntitlementsService) private readonly control: ControlEntitlementsService,
  ) {}

  @Get()
  @RequirePlatformPermissions("platform.tenants.read")
  read(@Param("tenantId") tenantId: string) {
    return this.control.read(tenantId);
  }

  @Put()
  @RequirePlatformPermissions("platform.tenants.update")
  save(
    @Param("tenantId") tenantId: string,
    @Body(strictDto(SaveControlEntitlementsDto)) dto: SaveControlEntitlementsDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.control.save(tenantId, dto, actor);
  }

  @Post("import-legacy")
  @RequirePlatformPermissions("platform.tenants.update")
  importLegacy(@Param("tenantId") tenantId: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.control.importLegacy(tenantId, actor);
  }
}
