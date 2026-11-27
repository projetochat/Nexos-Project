import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  Post,
  Put,
  UseFilters,
  UseGuards,
} from "@nestjs/common";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthenticatedUser } from "../auth/auth.types";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { PlatformAuthGuard } from "./platform-auth.guard";
import { RequirePlatformPermissions } from "./platform-auth.decorator";
import { PlatformExceptionFilter } from "./platform-exception.filter";
import { ProductCatalogService } from "./product-catalog.service";
import { SaveCatalogProductDto } from "./product-catalog.dto";

@Controller("platform/products")
@UseGuards(JwtAuthGuard, PlatformAuthGuard)
@UseFilters(PlatformExceptionFilter)
export class ProductCatalogController {
  constructor(@Inject(ProductCatalogService) private readonly catalog: ProductCatalogService) {}
  @Get()
  @RequirePlatformPermissions("platform.plans.read")
  list() {
    return this.catalog.list();
  }
  @Post()
  @RequirePlatformPermissions("platform.plans.create")
  create(@Body() dto: SaveCatalogProductDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.catalog.save(null, dto, actor);
  }
  @Put(":id")
  @RequirePlatformPermissions("platform.plans.update")
  update(
    @Param("id") id: string,
    @Body() dto: SaveCatalogProductDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.catalog.save(id, dto, actor);
  }
  @Delete(":id")
  @RequirePlatformPermissions("platform.plans.archive")
  archive(@Param("id") id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.catalog.archive(id, actor);
  }
}
