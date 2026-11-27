import { migrateConversationDepartment } from "../conversations/department-reference.participant";
import { DirectoryDepartmentsService } from "./directory-departments.service";
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  NotFoundException,
  Optional,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { IsIn, IsOptional, IsUUID } from "class-validator";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthenticatedUser } from "../auth/auth.types";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { RequireAnyPermission, RequirePermissions } from "../auth/permissions.decorator";
import { PermissionsGuard } from "../auth/permissions.guard";
import {
  departmentIdAccess,
  roleChatDepartmentIds,
  roleChatScopes,
  roleConnectionIds,
} from "../auth/connection-access";
import { ConversationStatus, MembershipStatus, Prisma } from "../generated/prisma";
import { MessagesService } from "../conversations/messages.service";
import { PrismaService } from "../prisma/prisma.service";
import { normalizeRegistrationText } from "../common/registration-case";
import { PlanEntitlementService } from "../platform/plan-entitlement.service";
import { RealtimePublisher } from "../realtime/realtime.publisher";
import { AssignDepartmentMemberDto } from "./dto/assign-department-member.dto";
import { CreateDepartmentDto } from "./dto/create-department.dto";
import { UpdateDepartmentDto } from "./dto/update-department.dto";
import { DeactivateDepartmentDto } from "./dto/deactivate-department.dto";
import {
  changedDeletion,
  ConfirmDeletionDto,
  deletionSnapshot,
  type DeletionImpactPreview,
} from "../common/deletion-impact";

class ListDepartmentsQueryDto {
  @IsOptional()
  @IsUUID()
  connectionId?: string;

  @IsOptional()
  @IsIn(["active", "inactive", "all"])
  status?: "active" | "inactive" | "all";
}

@Controller("departments")
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class DepartmentsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(PlanEntitlementService) private readonly entitlements: PlanEntitlementService,
    @Optional() @Inject(MessagesService) private readonly messages?: MessagesService,
    @Optional() @Inject(RealtimePublisher) private readonly realtime?: RealtimePublisher,
  ) {}
  private get directoryCatalog() {
    return new DirectoryDepartmentsService(
      this.prisma,
      this.entitlements,
      this.messages,
      this.realtime,
    );
  }

  @Get()
  @RequirePermissions("departments.read")
  async list(
    @CurrentUser() current: AuthenticatedUser,
    @Query() query: ListDepartmentsQueryDto = {},
  ) {
    return this.directoryCatalog.list(current, query);
  }

  @Get("chat-scope")
  @RequireAnyPermission(
    "conversations.read",
    "dashboard.read",
    "history.read",
    "contacts.read",
    "campaigns.read",
    "tickets.read",
  )
  async listChatScope(@CurrentUser() current: AuthenticatedUser) {
    return this.directoryCatalog.listChatScope(current);
  }

  @Get("connection-options")
  @RequireAnyPermission("departments.read", "departments.create", "departments.update")
  async connectionOptions(@CurrentUser() current: AuthenticatedUser) {
    return this.directoryCatalog.connectionOptions(current);
  }

  @Get(":id")
  @RequirePermissions("departments.read")
  async findOne(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.directoryCatalog.findOne(id, current);
  }

  @Get(":id/deactivation-preview")
  @RequirePermissions("departments.update")
  async deactivationPreview(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.directoryCatalog.deactivationPreview(id, current);
  }

  @Post(":id/deactivate")
  @RequirePermissions("departments.update")
  async deactivateWithMigration(
    @Param("id") id: string,
    @Body() dto: DeactivateDepartmentDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.directoryCatalog.deactivateWithMigration(id, dto, current);
  }

  @Post()
  @RequirePermissions("departments.create")
  async create(@Body() dto: CreateDepartmentDto, @CurrentUser() current: AuthenticatedUser) {
    return this.directoryCatalog.create(dto, current);
  }

  @Patch(":id")
  @RequirePermissions("departments.update")
  async update(
    @Param("id") id: string,
    @Body() dto: UpdateDepartmentDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.directoryCatalog.update(id, dto, current);
  }

  @Delete(":id")
  @RequirePermissions("departments.delete")
  async remove(
    @Param("id") id: string,
    @Body() dto: ConfirmDeletionDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.directoryCatalog.remove(id, dto, current);
  }

  @Get(":id/deletion-preview")
  @RequirePermissions("departments.delete")
  async deletionPreview(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.directoryCatalog.deletionPreview(id, current);
  }

  @Post(":id/members")
  @RequirePermissions("departments.update")
  async assignMember(
    @Param("id") id: string,
    @Body() dto: AssignDepartmentMemberDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.directoryCatalog.assignMember(id, dto, current);
  }

  @Delete(":id/members/:membershipId")
  @RequirePermissions("departments.update")
  async removeMember(
    @Param("id") id: string,
    @Param("membershipId") membershipId: string,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.directoryCatalog.removeMember(id, membershipId, current);
  }
}
