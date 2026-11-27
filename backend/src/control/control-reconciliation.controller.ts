import { Controller, Get, Inject, Param, UseGuards } from "@nestjs/common";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { PlatformAuthGuard } from "../platform/platform-auth.guard";
import { RequirePlatformPermissions } from "../platform/platform-auth.decorator";
import { ControlReconciliationService } from "./control-reconciliation.service";

@Controller("platform/control/tenants/:tenantId/reconciliation")
@UseGuards(JwtAuthGuard, PlatformAuthGuard)
export class ControlReconciliationController {
  constructor(
    @Inject(ControlReconciliationService)
    private readonly reconciliation: ControlReconciliationService,
  ) {}

  @Get()
  @RequirePlatformPermissions("platform.tenants.read")
  preview(@Param("tenantId") tenantId: string) {
    return this.reconciliation.preview(tenantId);
  }
}
