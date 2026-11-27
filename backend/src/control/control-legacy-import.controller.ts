import { Body, Controller, Inject, Post, UseGuards } from "@nestjs/common";
import {
  IsArray,
  ArrayMinSize,
  ArrayMaxSize,
  IsUUID,
  IsBoolean,
  IsOptional,
  IsObject,
} from "class-validator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthenticatedUser } from "../auth/auth.types";
import { PlatformAuthGuard } from "../platform/platform-auth.guard";
import { RequirePlatformPermissions } from "../platform/platform-auth.decorator";
import { strictDto } from "../common/dto-validation";
import { ControlLegacyImportService } from "./control-legacy-import.service";
export class PreviewControlImportDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @IsUUID(undefined, { each: true })
  tenantIds!: string[];
  @IsOptional() @IsBoolean() allowExpectedRoot?: boolean;
}
export class ApplyControlImportDto {
  @IsObject() manifest!: Record<string, unknown>;
}
@Controller("platform/control/imports")
@UseGuards(JwtAuthGuard, PlatformAuthGuard)
export class ControlLegacyImportController {
  constructor(
    @Inject(ControlLegacyImportService) private readonly imports: ControlLegacyImportService,
  ) {}
  @Post("preview")
  @RequirePlatformPermissions("platform.tenants.read")
  preview(
    @Body(strictDto(PreviewControlImportDto)) dto: PreviewControlImportDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.imports.preview(dto.tenantIds, dto.allowExpectedRoot === true, actor);
  }
  @Post("apply")
  @RequirePlatformPermissions("platform.tenants.read", "platform.tenants.update")
  apply(
    @Body(strictDto(ApplyControlImportDto)) dto: ApplyControlImportDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.imports.apply(dto.manifest, actor);
  }
}
