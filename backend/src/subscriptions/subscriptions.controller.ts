import {
  subscriptionDashboard,
  subscriptionDashboardDetails,
  readSubscriptionDashboard,
  saveSubscriptionDashboard,
} from "./subscription-dashboard";
import { IsInt, IsOptional, IsArray, Min } from "class-validator";
import { PrismaService } from "../prisma/prisma.service";
import { strictDto } from "../common/dto-validation";
import { Body, Controller, Get, Inject, Param, Post, Put, Query, UseGuards } from "@nestjs/common";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthenticatedUser } from "../auth/auth.types";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { PermissionsGuard } from "../auth/permissions.guard";
import { RequirePermissions } from "../auth/permissions.decorator";
import { RequireTenantFeature } from "../platform/tenant-feature.decorator";
import { TenantFeatureGuard } from "../platform/tenant-feature.guard";
import { SubscriptionsService } from "./subscriptions.service";
import {
  CommercialInvoiceStatusDto,
  CommercialQueryDto,
  CreateCommercialInvoiceDto,
  RevisionDto,
  SaveContractDto,
  SavePlanDto,
  SaveProductDto,
  CancelCommercialContractDto,
} from "./subscriptions.dto";

class DashboardConfigurationDto {
  @IsInt() @Min(0) expectedRevision!: number;
  @IsOptional() @IsArray() components!: unknown[] | null;
}
@Controller("subscriptions")
@RequireTenantFeature("subscriptions")
@UseGuards(JwtAuthGuard, PermissionsGuard, TenantFeatureGuard)
export class SubscriptionsController {
  constructor(
    @Inject(SubscriptionsService) private readonly commerce: SubscriptionsService,
    @Inject(PrismaService) private readonly dashboardDb: PrismaService,
  ) {}
  @Get("dashboard")
  @RequirePermissions("subscriptions.dashboard.read")
  dashboard(
    @CurrentUser() c: AuthenticatedUser,
    @Query("month") month?: string,
    @Query("currency") currency?: string,
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("planId") planId?: string,
    @Query("productId") productId?: string,
    @Query("drillGroup") drillGroup?: string,
    @Query("drillSegment") drillSegment?: string,
    @Query("page") page?: string,
  ) {
    if (drillGroup !== undefined || drillSegment !== undefined)
      return subscriptionDashboardDetails(this.dashboardDb, c, month, currency, new Date(), {
        from,
        to,
        planId,
        productId,
        drillGroup,
        drillSegment,
        page: page === undefined ? undefined : Number(page),
      });
    return subscriptionDashboard(this.dashboardDb, c, month, currency, new Date(), {
      from,
      to,
      planId,
      productId,
    });
  }
  @Get("dashboard/configuration")
  @RequirePermissions("subscriptions.dashboard.read")
  dashboardConfiguration(@CurrentUser() c: AuthenticatedUser) {
    return readSubscriptionDashboard(this.dashboardDb, c);
  }
  @Put("dashboard/configuration")
  @RequirePermissions("subscriptions.dashboard.read", "subscriptions.dashboard.configure")
  updateDashboardConfiguration(
    @CurrentUser() c: AuthenticatedUser,
    @Body(strictDto(DashboardConfigurationDto)) dto: DashboardConfigurationDto,
  ) {
    return saveSubscriptionDashboard(this.dashboardDb, c, dto.expectedRevision, dto.components);
  }

  @Get("products")
  @RequirePermissions("subscriptions.products.read")
  products(
    @Query(strictDto(CommercialQueryDto)) q: CommercialQueryDto,
    @CurrentUser() c: AuthenticatedUser,
  ) {
    return this.commerce.list("products", c, q.page, q.pageSize, { q: q.q, status: q.status });
  }
  @Get("products/:id")
  @RequirePermissions("subscriptions.products.read")
  product(@Param("id") id: string, @CurrentUser() c: AuthenticatedUser) {
    return this.commerce.detail("products", id, c);
  }
  @Post("products")
  @RequirePermissions("subscriptions.products.create")
  createProduct(
    @Body(strictDto(SaveProductDto)) dto: SaveProductDto,
    @CurrentUser() c: AuthenticatedUser,
  ) {
    return this.commerce.saveProduct(null, dto, c);
  }
  @Put("products/:id")
  @RequirePermissions("subscriptions.products.update")
  updateProduct(
    @Param("id") id: string,
    @Body(strictDto(SaveProductDto)) dto: SaveProductDto,
    @CurrentUser() c: AuthenticatedUser,
  ) {
    return this.commerce.saveProduct(id, dto, c);
  }
  @Post("products/:id/archive")
  @RequirePermissions("subscriptions.products.archive")
  archiveProduct(
    @Param("id") id: string,
    @Body(strictDto(RevisionDto)) dto: RevisionDto,
    @CurrentUser() c: AuthenticatedUser,
  ) {
    return this.commerce.archive("products", id, dto.expectedRevision, c);
  }
  @Get("plans")
  @RequirePermissions("subscriptions.plans.read")
  plans(
    @Query(strictDto(CommercialQueryDto)) q: CommercialQueryDto,
    @CurrentUser() c: AuthenticatedUser,
  ) {
    return this.commerce.list("plans", c, q.page, q.pageSize, { q: q.q, status: q.status });
  }
  @Get("plans/:id")
  @RequirePermissions("subscriptions.plans.read")
  plan(@Param("id") id: string, @CurrentUser() c: AuthenticatedUser) {
    return this.commerce.detail("plans", id, c);
  }
  @Post("plans")
  @RequirePermissions("subscriptions.plans.create")
  createPlan(@Body(strictDto(SavePlanDto)) dto: SavePlanDto, @CurrentUser() c: AuthenticatedUser) {
    return this.commerce.savePlan(null, dto, c);
  }
  @Put("plans/:id")
  @RequirePermissions("subscriptions.plans.update")
  updatePlan(
    @Param("id") id: string,
    @Body(strictDto(SavePlanDto)) dto: SavePlanDto,
    @CurrentUser() c: AuthenticatedUser,
  ) {
    return this.commerce.savePlan(id, dto, c);
  }
  @Post("plans/:id/archive")
  @RequirePermissions("subscriptions.plans.archive")
  archivePlan(
    @Param("id") id: string,
    @Body(strictDto(RevisionDto)) dto: RevisionDto,
    @CurrentUser() c: AuthenticatedUser,
  ) {
    return this.commerce.archive("plans", id, dto.expectedRevision, c);
  }
  @Get("contracts")
  @RequirePermissions("subscriptions.contracts.read")
  contracts(
    @Query(strictDto(CommercialQueryDto)) q: CommercialQueryDto,
    @CurrentUser() c: AuthenticatedUser,
  ) {
    return this.commerce.list("contracts", c, q.page, q.pageSize, { q: q.q, status: q.status });
  }
  @Get("contracts/:id")
  @RequirePermissions("subscriptions.contracts.read")
  contract(@Param("id") id: string, @CurrentUser() c: AuthenticatedUser) {
    return this.commerce.detail("contracts", id, c);
  }
  @Post("contracts")
  @RequirePermissions("subscriptions.contracts.create")
  createContract(
    @Body(strictDto(SaveContractDto)) dto: SaveContractDto,
    @CurrentUser() c: AuthenticatedUser,
  ) {
    return this.commerce.saveContract(null, dto, c);
  }
  @Put("contracts/:id")
  @RequirePermissions("subscriptions.contracts.update")
  updateContract(
    @Param("id") id: string,
    @Body(strictDto(SaveContractDto)) dto: SaveContractDto,
    @CurrentUser() c: AuthenticatedUser,
  ) {
    return this.commerce.saveContract(id, dto, c);
  }
  @Post("contracts/:id/cancel")
  @RequirePermissions("subscriptions.contracts.cancel")
  cancel(
    @Param("id") id: string,
    @Body(strictDto(CancelCommercialContractDto)) dto: CancelCommercialContractDto,
    @CurrentUser() c: AuthenticatedUser,
  ) {
    return this.commerce.cancelContract(id, dto.expectedRevision, dto.reason, c);
  }
  @Get("invoices")
  @RequirePermissions("subscriptions.finance.read")
  invoices(
    @Query(strictDto(CommercialQueryDto)) q: CommercialQueryDto,
    @CurrentUser() c: AuthenticatedUser,
  ) {
    return this.commerce.list("invoices", c, q.page, q.pageSize, { q: q.q, status: q.status });
  }
  @Get("invoices/:id")
  @RequirePermissions("subscriptions.finance.read")
  invoice(@Param("id") id: string, @CurrentUser() c: AuthenticatedUser) {
    return this.commerce.detail("invoices", id, c);
  }
  @Post("invoices")
  @RequirePermissions("subscriptions.finance.create")
  createInvoice(
    @Body(strictDto(CreateCommercialInvoiceDto)) dto: CreateCommercialInvoiceDto,
    @CurrentUser() c: AuthenticatedUser,
  ) {
    return this.commerce.createInvoice(dto, c);
  }
  @Post("invoices/:id/status")
  @RequirePermissions("subscriptions.finance.settle")
  invoiceStatus(
    @Param("id") id: string,
    @Body(strictDto(CommercialInvoiceStatusDto)) dto: CommercialInvoiceStatusDto,
    @CurrentUser() c: AuthenticatedUser,
  ) {
    return this.commerce.invoiceStatus(id, dto.expectedRevision, dto.status, dto.reason, c);
  }
}
