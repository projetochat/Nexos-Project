import { Controller, Get, Inject, UseGuards } from "@nestjs/common";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthenticatedUser } from "../auth/auth.types";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { PlanEntitlementService } from "../platform/plan-entitlement.service";

@Controller("tenant")
@UseGuards(JwtAuthGuard)
export class TenantEntitlementsController {
  constructor(
    @Inject(PlanEntitlementService) private readonly entitlements: PlanEntitlementService,
  ) {}

  @Get("entitlements")
  async current(@CurrentUser() current: AuthenticatedUser) {
    const effective = await this.entitlements.getEntitlements(current.tenantId);
    return { tenantId: current.tenantId, features: effective.features, limits: effective.limits };
  }
}
