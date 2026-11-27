import { Body, Controller, Get, Inject, Param, Patch, Post, UseGuards } from "@nestjs/common";
import { Allow, IsInt, IsString, IsUUID, Max, MaxLength, Min, MinLength } from "class-validator";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthenticatedUser } from "../auth/auth.types";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { PermissionsGuard } from "../auth/permissions.guard";
import { RequirePermissions } from "../auth/permissions.decorator";
import { RequireTenantFeature } from "../platform/tenant-feature.decorator";
import { TenantFeatureGuard } from "../platform/tenant-feature.guard";
import { strictDto } from "../common/dto-validation";
import { BotFlowService } from "./bot-flow.service";
import type { BotFlowGraph } from "./bot-flow-policy";
export class SaveBotFlowDto {
  @IsString() @MinLength(1) @MaxLength(120) name!: string;
  @IsInt() @Min(0) @Max(2147483646) expectedRevision!: number;
  @Allow() graph!: BotFlowGraph;
}
export class PublishBotFlowDto {
  @IsUUID("4") connectionId!: string;
  @IsInt() @Min(1) @Max(2147483646) expectedRevision!: number;
}
export class ArchiveBotFlowDto {
  @IsInt() @Min(1) @Max(2147483646) expectedRevision!: number;
}
@Controller("chat/bot-flows")
@RequireTenantFeature("chat")
@UseGuards(JwtAuthGuard, PermissionsGuard, TenantFeatureGuard)
export class BotFlowController {
  constructor(@Inject(BotFlowService) private readonly service: BotFlowService) {}
  @Get()
  @RequirePermissions("bot_flows.read")
  list(@CurrentUser() current: AuthenticatedUser) {
    return this.service.list(current);
  }
  @Post()
  @RequirePermissions("bot_flows.create")
  create(
    @CurrentUser() current: AuthenticatedUser,
    @Body(strictDto(SaveBotFlowDto)) input: SaveBotFlowDto,
  ) {
    return this.service.save(current, input);
  }
  @Patch(":id")
  @RequirePermissions("bot_flows.update")
  update(
    @CurrentUser() current: AuthenticatedUser,
    @Param("id") id: string,
    @Body(strictDto(SaveBotFlowDto)) input: SaveBotFlowDto,
  ) {
    return this.service.save(current, { ...input, id });
  }
  @Post(":id/publish")
  @RequirePermissions("bot_flows.update")
  publish(
    @CurrentUser() current: AuthenticatedUser,
    @Param("id") id: string,
    @Body(strictDto(PublishBotFlowDto)) input: PublishBotFlowDto,
  ) {
    return this.service.publish(current, id, input.connectionId, input.expectedRevision);
  }
  @Post(":id/unbind")
  @RequirePermissions("bot_flows.update")
  unbind(
    @CurrentUser() current: AuthenticatedUser,
    @Param("id") id: string,
    @Body(strictDto(PublishBotFlowDto)) input: PublishBotFlowDto,
  ) {
    return this.service.unbind(current, id, input.connectionId);
  }

  @Post(":id/archive")
  @RequirePermissions("bot_flows.delete")
  archive(
    @CurrentUser() current: AuthenticatedUser,
    @Param("id") id: string,
    @Body(strictDto(ArchiveBotFlowDto)) input: ArchiveBotFlowDto,
  ) {
    return this.service.archive(current, id, input.expectedRevision);
  }
}
