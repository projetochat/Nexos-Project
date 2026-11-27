import { strictDto } from "../common/dto-validation";
import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";

import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthenticatedUser } from "../auth/auth.types";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { RequireAnyPermission, RequirePermissions } from "../auth/permissions.decorator";
import { PermissionsGuard } from "../auth/permissions.guard";

import { AssignDepartmentMemberDto } from "./dto/assign-department-member.dto";
import { CreateDepartmentDto } from "./dto/create-department.dto";
import { UpdateDepartmentDto } from "./dto/update-department.dto";
import { DeactivateDepartmentDto } from "./dto/deactivate-department.dto";
import { ConfirmDeletionDto } from "../common/deletion-impact";
import { UpdateDepartmentRoutingDto } from "./dto/update-department-routing.dto";
import {
  DirectoryDepartmentsService,
  ListDepartmentsQueryDto,
} from "./directory-departments.service";
@Controller("departments")
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class DirectoryDepartmentsController {
  constructor(
    @Inject(DirectoryDepartmentsService) private readonly service: DirectoryDepartmentsService,
  ) {}
  @Get()
  @RequirePermissions("departments.read")
  async list(
    @CurrentUser() current: AuthenticatedUser,
    @Query(strictDto(ListDepartmentsQueryDto)) query: ListDepartmentsQueryDto = {},
  ) {
    return this.service.list(current, query);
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
    return this.service.listChatScope(current);
  }
  @Get("connection-options")
  @RequireAnyPermission("departments.read", "departments.create", "departments.update")
  async connectionOptions(@CurrentUser() current: AuthenticatedUser) {
    return this.service.connectionOptions(current);
  }
  @Get(":id")
  @RequirePermissions("departments.read")
  async findOne(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.service.findOne(id, current);
  }
  @Get(":id/routing")
  @RequirePermissions("departments.read")
  async routingConfiguration(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.service.routingConfiguration(id, current);
  }
  @Patch(":id/routing")
  @RequirePermissions("departments.update")
  async updateRoutingConfiguration(
    @Param("id") id: string,
    @Body(strictDto(UpdateDepartmentRoutingDto)) dto: UpdateDepartmentRoutingDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.service.updateRoutingConfiguration(id, dto, current);
  }
  @Get(":id/deactivation-preview")
  @RequirePermissions("departments.update")
  async deactivationPreview(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.service.deactivationPreview(id, current);
  }
  @Post(":id/deactivate")
  @RequirePermissions("departments.update")
  async deactivateWithMigration(
    @Param("id") id: string,
    @Body(strictDto(DeactivateDepartmentDto)) dto: DeactivateDepartmentDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.service.deactivateWithMigration(id, dto, current);
  }
  @Post()
  @RequirePermissions("departments.create")
  async create(
    @Body(strictDto(CreateDepartmentDto)) dto: CreateDepartmentDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.service.create(dto, current);
  }
  @Patch(":id")
  @RequirePermissions("departments.update")
  async update(
    @Param("id") id: string,
    @Body(strictDto(UpdateDepartmentDto)) dto: UpdateDepartmentDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.service.update(id, dto, current);
  }
  @Delete(":id")
  @RequirePermissions("departments.delete")
  async remove(
    @Param("id") id: string,
    @Body(strictDto(ConfirmDeletionDto)) dto: ConfirmDeletionDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.service.remove(id, dto, current);
  }
  @Get(":id/deletion-preview")
  @RequirePermissions("departments.delete")
  async deletionPreview(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.service.deletionPreview(id, current);
  }
  @Post(":id/members")
  @RequirePermissions("departments.update")
  async assignMember(
    @Param("id") id: string,
    @Body(strictDto(AssignDepartmentMemberDto)) dto: AssignDepartmentMemberDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.service.assignMember(id, dto, current);
  }
  @Delete(":id/members/:membershipId")
  @RequirePermissions("departments.update")
  async removeMember(
    @Param("id") id: string,
    @Param("membershipId") membershipId: string,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.service.removeMember(id, membershipId, current);
  }
}
