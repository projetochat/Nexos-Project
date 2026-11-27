import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  Put,
  UseFilters,
  UseGuards,
} from "@nestjs/common";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthenticatedUser } from "../auth/auth.types";
import { PlatformAuthGuard } from "./platform-auth.guard";
import { RequirePlatformPermissions } from "./platform-auth.decorator";
import { PlatformExceptionFilter } from "./platform-exception.filter";
import {
  RootCustomerLinkService,
  LinkRootCustomerDto,
  UnlinkRootCustomerDto,
} from "./root-customer-link.service";
@Controller("platform/clients/:id/operational-link")
@UseGuards(JwtAuthGuard, PlatformAuthGuard)
@UseFilters(PlatformExceptionFilter)
export class RootCustomerLinkController {
  constructor(@Inject(RootCustomerLinkService) private readonly links: RootCustomerLinkService) {}
  @Get() @RequirePlatformPermissions("platform.tenants.read") read(
    @Param("id") id: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.links.read(id, actor);
  }
  @Put() @RequirePlatformPermissions("platform.tenants.update") link(
    @Param("id") id: string,
    @Body() dto: LinkRootCustomerDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.links.link(id, dto, actor);
  }
  @Delete() @RequirePlatformPermissions("platform.tenants.update") unlink(
    @Param("id") id: string,
    @Body() dto: UnlinkRootCustomerDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.links.unlink(id, dto, actor);
  }
}
