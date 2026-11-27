import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { PrismaService } from "../prisma/prisma.service";
import type { AuthenticatedRequest } from "../auth/jwt-auth.guard";
import { assertCentralAuthority } from "../auth/central-authority";
import {
  PLATFORM_PERMISSIONS_KEY,
  PLATFORM_SETTINGS_READ_KEY,
  type PlatformPermission,
} from "./platform-auth.decorator";

const highRiskPermissions = new Set<PlatformPermission>([
  "platform.tenants.update",
  "platform.tenants.suspend",
  "platform.tenants.terminate",
  "platform.plans.create",
  "platform.plans.update",
  "platform.plans.archive",
  "platform.subscriptions.create",
  "platform.subscriptions.update",
  "platform.subscriptions.cancel",
  "platform.subscriptions.delete",
  "platform.finance.update",
  "platform.impersonation.start",
  "platform.settings.update",
]);

@Injectable()
export class PlatformAuthGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(PrismaService) private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext) {
    const required = this.reflector.getAllAndOverride<PlatformPermission[]>(
      PLATFORM_PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const current = request.user;
    if (!current) throw new UnauthorizedException("Token ausente.");
    const { membership, centralPermissions: permissions } = await assertCentralAuthority(
      this.prisma,
      current,
    );
    const sectionRead = this.reflector.getAllAndOverride<boolean>(PLATFORM_SETTINGS_READ_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const usingSectionAccess = Boolean(
      sectionRead &&
      required?.length &&
      !required.every((permission) => permissions.includes(permission)) &&
      permissions.includes("platform.settings.update"),
    );
    if (
      required?.length &&
      !required.every((permission) => permissions.includes(permission)) &&
      !usingSectionAccess
    ) {
      throw new ForbiddenException({
        code: "PLATFORM_PERMISSION_DENIED",
        message: "Permissão insuficiente no plano de controle.",
      });
    }
    if (usingSectionAccess || required?.some((permission) => highRiskPermissions.has(permission))) {
      const activeImpersonation = await this.prisma.impersonationSession.findFirst({
        where: { actorUserId: current.userId, status: "ACTIVE", expiresAt: { gt: new Date() } },
        select: { id: true },
      });
      if (activeImpersonation) {
        throw new ForbiddenException({
          code: "IMPERSONATION_HIGH_RISK_ACTION_BLOCKED",
          message: "A ação deve ser executada fora de uma sessão de impersonação.",
        });
      }
    }
    request.user.roleId = membership.roleId;
    request.user.roleKey = membership.role.key;
    request.user.platformPermissions = permissions;
    request.user.context = "platform";
    return true;
  }
}
