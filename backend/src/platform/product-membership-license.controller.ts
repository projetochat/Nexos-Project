import { Body, Controller, Get, Inject, Param, Put, UseGuards } from "@nestjs/common";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { PlatformAuthGuard } from "./platform-auth.guard";
import { RequirePlatformPermissions } from "./platform-auth.decorator";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthenticatedUser } from "../auth/auth.types";
import {
  ProductMembershipLicenseService,
  UpdateMembershipProductsDto,
} from "./product-membership-license.service";
@Controller("platform/tenants/:tenantId/memberships/:id/products")
@UseGuards(JwtAuthGuard, PlatformAuthGuard)
export class PlatformProductMembershipController {
  constructor(
    @Inject(ProductMembershipLicenseService)
    private readonly licenses: ProductMembershipLicenseService,
  ) {}
  @Get() @RequirePlatformPermissions("platform.tenants.read") list(
    @Param("tenantId") tenantId: string,
    @Param("id") id: string,
  ) {
    return this.licenses.list(tenantId, id);
  }
  @Put() @RequirePlatformPermissions("platform.tenants.update") replace(
    @Param("tenantId") tenantId: string,
    @Param("id") id: string,
    @Body() dto: UpdateMembershipProductsDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.licenses.replace(tenantId, id, dto, actor.userId, actor.platformRole);
  }
}
