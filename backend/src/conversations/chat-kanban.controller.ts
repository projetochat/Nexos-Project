import { Body, Controller, Get, Inject, Patch, Query, UseGuards } from "@nestjs/common";
import { Allow, IsIn, IsInt, IsOptional, IsString, IsUUID, MaxLength, Min } from "class-validator";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthenticatedUser } from "../auth/auth.types";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { PermissionsGuard } from "../auth/permissions.guard";
import { RequirePermissions, RequireAnyPermission } from "../auth/permissions.decorator";
import { strictDto } from "../common/dto-validation";
import { ChatKanbanService } from "./chat-kanban.service";
class Filters {
  @IsOptional() @IsIn(["all", "open", "closed"]) status?: string;
  @IsOptional() @IsString() @MaxLength(100) search?: string;
  @IsOptional() @IsUUID("4") after?: string;
  @IsOptional() @IsString() @MaxLength(100) tagId?: string;
}
class Configure {
  @IsInt() @Min(0) revision!: number;
  @Allow() stages!: unknown;
}
class Move {
  @IsInt() @Min(0) revision!: number;
  @IsUUID("4") conversationId!: string;
  @Allow() stageId!: string | null;
}
@Controller("chat/kanban")
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class ChatKanbanController {
  constructor(@Inject(ChatKanbanService) private readonly service: ChatKanbanService) {}
  @Get() @RequireAnyPermission("kanban.access", "kanban.configure") list(
    @CurrentUser() c: AuthenticatedUser,
    @Query(strictDto(Filters)) q: Filters,
  ) {
    return this.service.list(c, q);
  }
  @Patch("configuration") @RequirePermissions("kanban.configure") configure(
    @CurrentUser() c: AuthenticatedUser,
    @Body(strictDto(Configure)) b: Configure,
  ) {
    return this.service.configure(c, b);
  }
  @Patch("card") @RequireAnyPermission("kanban.access", "kanban.configure") move(
    @CurrentUser() c: AuthenticatedUser,
    @Body(strictDto(Move)) b: Move,
  ) {
    return this.service.move(c, b);
  }
}
