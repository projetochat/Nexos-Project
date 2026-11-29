import {
  Body,
  Controller,
  Get,
  Inject,
  Patch,
  Post,
  UseGuards,
  BadRequestException,
} from "@nestjs/common";
import {
  IsBoolean,
  IsDateString,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  Equals,
} from "class-validator";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthenticatedUser } from "../auth/auth.types";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { PermissionsGuard } from "../auth/permissions.guard";
import { RequirePermissions } from "../auth/permissions.decorator";
import { strictDto } from "../common/dto-validation";
import { HistoryRetentionService } from "./history-retention.service";
class DaysDto {
  @IsInt() @Min(1) @Max(36500) days!: number;
  @IsOptional() @IsBoolean() media?: boolean;
  @IsOptional() @IsBoolean() texts?: boolean;
}
class ConfigurationDto extends DaysDto {
  @IsBoolean() enabled!: boolean;
  @IsInt() @Min(0) @Max(2147483645) revision!: number;
}
class CleanDto extends DaysDto {
  @Equals(true) confirmed!: true;
  @IsDateString() cutoff!: string;
  @IsOptional() @IsString() @MaxLength(100) cursor?: string;
}
@Controller("chat/history-retention")
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermissions("conversations.history.configure")
export class HistoryRetentionController {
  constructor(@Inject(HistoryRetentionService) private readonly service: HistoryRetentionService) {}
  @Get() configuration(@CurrentUser() current: AuthenticatedUser) {
    return this.service.configuration(current.tenantId);
  }
  @Patch() save(
    @CurrentUser() current: AuthenticatedUser,
    @Body(strictDto(ConfigurationDto)) input: ConfigurationDto,
  ) {
    return this.service.save(current.tenantId, input);
  }
  @Post("preview") preview(
    @CurrentUser() current: AuthenticatedUser,
    @Body(strictDto(DaysDto)) input: DaysDto,
  ) {
    return this.service.preview(current.tenantId, input.days, input);
  }
  @Post("clean") clean(
    @CurrentUser() current: AuthenticatedUser,
    @Body(strictDto(CleanDto)) input: CleanDto,
  ) {
    const cutoff = new Date(input.cutoff),
      latest = this.service.cutoff(input.days);
    if (cutoff.getTime() > latest.getTime() || cutoff.getTime() < latest.getTime() - 3600000)
      throw new BadRequestException("A confirmação expirou. Confira novamente o período.");
    return this.service.cleanBatch(
      current.tenantId,
      cutoff,
      100,
      input.cursor,
      undefined,
      current.membershipId,
      input,
    );
  }
}
