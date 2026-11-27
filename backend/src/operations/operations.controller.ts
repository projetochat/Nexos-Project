import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Inject,
  Param,
  Put,
  Query,
  Res,
  UseGuards,
} from "@nestjs/common";
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from "class-validator";
import { Transform, Type } from "class-transformer";
import type { Response } from "express";
import type { AuthenticatedUser } from "../auth/auth.types";
import { CurrentUser } from "../auth/current-user.decorator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { RequireAnyPermission, RequirePermissions } from "../auth/permissions.decorator";
import { PermissionsGuard } from "../auth/permissions.guard";
import { OperationsService } from "./operations.service";

class OperationalQueryDto {
  @IsOptional()
  @IsIn([
    "today",
    "yesterday",
    "week",
    "previous_week",
    "month",
    "previous_month",
    "year",
    "previous_year",
    "7d",
    "30d",
    "custom",
  ])
  period?:
    | "today"
    | "yesterday"
    | "week"
    | "previous_week"
    | "month"
    | "previous_month"
    | "year"
    | "previous_year"
    | "7d"
    | "30d"
    | "custom";

  @IsOptional()
  @IsString()
  start?: string;

  @IsOptional()
  @IsString()
  end?: string;

  @IsOptional()
  @IsString()
  q?: string;

  @IsOptional()
  @IsIn(["all", "contacts", "groups"])
  conversationType?: "all" | "contacts" | "groups";

  @IsOptional()
  @IsString()
  departmentId?: string;

  @IsOptional()
  @IsString()
  assignedMembershipId?: string;

  @IsOptional()
  @IsUUID()
  closedByMembershipId?: string;

  @IsOptional()
  @Transform(({ value }) => (value === "true" ? true : value === "false" ? false : value))
  @IsBoolean()
  includeClosedByOptions?: boolean;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  customerId?: string;

  @IsOptional()
  @IsString()
  connectionId?: string;

  @IsOptional()
  @IsString()
  contactId?: string;

  @IsOptional()
  @IsString()
  conversationId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}

class HistoryQueryDto extends OperationalQueryDto {
  @IsOptional() @IsString() @MaxLength(16384) contactFilters?: string;
}

class ExportQueryDto extends OperationalQueryDto {
  @IsOptional()
  @IsIn(["csv", "xlsx", "pdf"])
  format?: "csv" | "xlsx" | "pdf";
}

class DashboardComponentQueryDto extends OperationalQueryDto {
  @IsOptional() @IsString() @MaxLength(200) segment?: string;
  @IsString()
  groupBy!: string;
}

class DashboardConfigurationDto {
  @IsObject()
  configuration!: Record<string, unknown>;
}

@Controller("operations")
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class OperationsController {
  constructor(@Inject(OperationsService) private readonly operations: OperationsService) {}

  @Get("dashboard")
  @RequirePermissions("dashboard.read")
  dashboard(@Query() query: OperationalQueryDto, @CurrentUser() current: AuthenticatedUser) {
    return this.operations.dashboard(current, query);
  }

  @Get("dashboard/configuration")
  @RequirePermissions("dashboard.read")
  dashboardConfiguration(@CurrentUser() current: AuthenticatedUser) {
    return this.operations.dashboardConfiguration(current);
  }

  @Put("dashboard/configuration")
  @RequirePermissions("dashboard.read")
  @RequireAnyPermission("dashboard.create", "dashboard.update", "dashboard.delete")
  updateDashboardConfiguration(
    @Body() dto: DashboardConfigurationDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    return this.operations.updateDashboardConfiguration(current, dto.configuration);
  }

  @Get("dashboard/component-data")
  @RequirePermissions("dashboard.read")
  dashboardComponentData(
    @Query() query: DashboardComponentQueryDto,
    @CurrentUser() current: AuthenticatedUser,
  ) {
    if (query.segment !== undefined) {
      // PermissionsGuard has revalidated the current role, module and membership.
      if (!current.permissions?.includes("conversations.read"))
        throw new ForbiddenException("Permissão insuficiente.");
      return this.operations.dashboardDrillDown(current, { ...query, segment: query.segment });
    }
    return this.operations.dashboardComponentData(current, query);
  }

  @Get("history/conversations")
  @RequirePermissions("history.read")
  history(@Query() query: HistoryQueryDto, @CurrentUser() current: AuthenticatedUser) {
    return this.operations.history(current, query);
  }

  @Get("history/conversations/:id/timeline")
  @RequirePermissions("history.read")
  timeline(@Param("id") id: string, @CurrentUser() current: AuthenticatedUser) {
    return this.operations.timeline(current, id);
  }

  @Get("reports/attendance")
  @RequirePermissions("conversations.read")
  report(@Query() query: OperationalQueryDto, @CurrentUser() current: AuthenticatedUser) {
    return this.operations.report(current, query);
  }

  @Get("reports/attendance/export")
  @RequirePermissions("conversations.read")
  async export(
    @Query() query: ExportQueryDto,
    @CurrentUser() current: AuthenticatedUser,
    @Res() response: Response,
  ) {
    const exported = await this.operations.exportReport(current, query);
    response.setHeader("Content-Type", exported.contentType);
    response.setHeader("Content-Disposition", `attachment; filename="${exported.filename}"`);
    response.send(exported.body);
  }

  @Get("queues")
  @RequirePermissions("conversations.read")
  queues(@Query() query: OperationalQueryDto, @CurrentUser() current: AuthenticatedUser) {
    return this.operations.queues(current, query);
  }
}
