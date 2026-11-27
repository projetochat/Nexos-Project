import { Body, Controller, Get, Inject, Param, Put, UseGuards } from "@nestjs/common";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { PermissionsGuard } from "../auth/permissions.guard";
import { RequirePermissions } from "../auth/permissions.decorator";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthenticatedUser } from "../auth/auth.types";
import {
  ProductMembershipLicenseService,
  UpdateMembershipProductsDto,
} from "../platform/product-membership-license.service";
@Controller("users/:id/products")
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class ProductMembershipController {
  constructor(
    @Inject(ProductMembershipLicenseService)
    private readonly licenses: ProductMembershipLicenseService,
  ) {}
  @Get() @RequirePermissions("users.read") list(
    @Param("id") id: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.licenses.list(actor.tenantId, id);
  }
  @Put() @RequirePermissions("users.update") replace(
    @Param("id") id: string,
    @Body() dto: UpdateMembershipProductsDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.licenses.replace(actor.tenantId, id, dto, actor.userId);
  }
}
