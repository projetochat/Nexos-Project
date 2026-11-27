import { Body, Controller, Get, Inject, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { Allow, IsInt, IsOptional, IsUUID, Max, Min } from "class-validator";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthenticatedUser } from "../auth/auth.types";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { PermissionsGuard } from "../auth/permissions.guard";
import { RequireAnyPermission, RequirePermissions } from "../auth/permissions.decorator";
import { strictDto } from "../common/dto-validation";
import { ChatWaitingService } from "./chat-waiting.service";
export class UpdateChatWaitingDto {
  @IsInt() @Min(0) @Max(2147483646) expectedRevision!: number;
  @Allow() configuration!: unknown;
}
export class ChatWaitingFiltersDto {
  @IsOptional() @IsUUID("4") connectionId?: string;
  @IsOptional() @IsUUID("4") customerId?: string;
  @IsOptional() @IsUUID("4") departmentId?: string;
}
@Controller("chat/waiting")
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class ChatWaitingController {
  constructor(@Inject(ChatWaitingService) private readonly service: ChatWaitingService) {}
  @Get("configuration")
  @RequirePermissions("chat.configure")
  configuration(@CurrentUser() current: AuthenticatedUser) {
    return this.service.getConfiguration(current);
  }
  @Patch("configuration")
  @RequirePermissions("chat.configure")
  update(
    @CurrentUser() current: AuthenticatedUser,
    @Body(strictDto(UpdateChatWaitingDto)) dto: UpdateChatWaitingDto,
  ) {
    return this.service.saveConfiguration(current, dto);
  }
  @Get("summary")
  @RequireAnyPermission("dashboard.read", "conversations.read")
  summary(
    @CurrentUser() current: AuthenticatedUser,
    @Query(strictDto(ChatWaitingFiltersDto)) filters: ChatWaitingFiltersDto,
  ) {
    return this.service.summary(current, filters);
  }
  @Post("alerts/claim")
  @RequirePermissions("conversations.read")
  claim(@CurrentUser() current: AuthenticatedUser) {
    return this.service.claimAlerts(current);
  }
}
