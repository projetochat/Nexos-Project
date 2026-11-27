import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  ForbiddenException,
  UnauthorizedException,
} from "@nestjs/common";
import { Request } from "express";
import { Prisma } from "../generated/prisma";
import { PrismaService } from "../prisma/prisma.service";
import { PlanEntitlementService } from "../platform/plan-entitlement.service";
import { assertCentralAuthority } from "./central-authority";
import { AccessSessionVerifier } from "./access-session-verifier";
import type { AuthenticatedUser } from "./auth.types";

export type AuthenticatedRequest = Request & { user: AuthenticatedUser };

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    @Inject(AccessSessionVerifier)
    private readonly auth: Pick<AccessSessionVerifier, "verifyToken" | "assertAccessSession">,
    @Inject(PrismaService) private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const header = request.headers.authorization;
    const [scheme, token] = header?.split(" ") ?? [];
    if (scheme !== "Bearer" || !token) throw new UnauthorizedException("Token ausente.");

    const payload = await this.verifyAccessToken(token);
    if (payload.typ !== "access") throw new UnauthorizedException("Token inválido.");
    await this.auth.assertAccessSession(payload);

    const effectiveRoleKey = await this.assertOnboardingAccess(request, payload);

    request.user = {
      userId: payload.sub,
      tenantId: payload.tenantId,
      membershipId: payload.membershipId,
      roleId: payload.roleId,
      roleKey: effectiveRoleKey,
      platformRole: payload.platformRole,
      surface: payload.surface,
      iatMs: payload.iatMs,
      sid: payload.sid,
      parentSessionId: payload.parentSessionId,
      portalAccessId: payload.portalAccessId,
      impersonationSessionId: payload.impersonationSessionId,
      actorPlatformUserId: payload.actorPlatformUserId,
    };
    return true;
  }

  private async assertOnboardingAccess(
    request: Request,
    payload: Awaited<ReturnType<AccessSessionVerifier["verifyToken"]>>,
  ) {
    if (payload.surface !== "tenant" || !payload.tenantId) return payload.roleKey;
    const administrativePath = normalizeRequestPath(request.originalUrl || request.path);
    if (administrativePath === "/platform" || administrativePath.startsWith("/platform/")) {
      // Every /platform controller must retain PlatformAuthGuard; it verifies Root + profile.
      await assertCentralAuthority(this.prisma, {
        userId: payload.sub,
        tenantId: payload.tenantId,
        membershipId: payload.membershipId,
        roleId: payload.roleId,
        roleKey: payload.roleKey,
        platformRole: payload.platformRole,
        surface: payload.surface,
        sid: payload.sid,
        iatMs: payload.iatMs,
        portalAccessId: payload.portalAccessId,
        impersonationSessionId: payload.impersonationSessionId,
        parentSessionId: payload.parentSessionId,
      });
      return payload.roleKey;
    }
    const [state] = await this.prisma.$queryRaw<Array<{ status: string }>>(
      Prisma.sql`
        SELECT "status"::text AS "status"
        FROM "tenant_onboarding_states"
        WHERE "tenantId" = ${payload.tenantId}
        LIMIT 1
      `,
    );
    if (!state || state.status === "COMPLETED") return payload.roleKey;

    const membership = await this.prisma.tenantMembership.findFirst({
      where: {
        id: payload.membershipId,
        tenantId: payload.tenantId,
        userId: payload.sub,
        status: "ACTIVE",
        user: { status: "ACTIVE" },
        tenant: { status: { in: ["ACTIVE", "TRIAL"] } },
      },
      select: {
        role: { select: { key: true, active: true } },
        tenant: { select: { authRevokedAt: true } },
      },
    });
    if (!membership) throw new UnauthorizedException("Membership inativa ou inválida.");

    let roleKey = membership.role.key;
    if (payload.portalAccessId) {
      const portalAccess = await this.prisma.customerPortalAccess.findFirst({
        where: {
          id: payload.portalAccessId,
          tenantId: payload.tenantId,
          membershipId: payload.membershipId,
          active: true,
          contact: { active: true, archivedAt: null },
          customer: { status: "ACTIVE", archivedAt: null },
          branch: { status: "ACTIVE", archivedAt: null },
          OR: [
            { accessProfile: "FULL_ACCESS" },
            { department: { active: true, archivedAt: null } },
          ],
        },
        select: { id: true },
      });
      if (!portalAccess) throw new UnauthorizedException("Acesso ao Portal do Cliente inativo.");
      roleKey = "customer_portal";
    }
    if (
      !payload.portalAccessId &&
      !payload.impersonationSessionId &&
      !payload.parentSessionId &&
      roleKey !== "customer_portal" &&
      isIndependentRegistrationRequest(request.method.toUpperCase(), administrativePath)
    ) {
      if (
        !membership.role.active ||
        (membership.tenant.authRevokedAt &&
          (!payload.iatMs || payload.iatMs < membership.tenant.authRevokedAt.getTime()))
      )
        throw new UnauthorizedException("Perfil inativo ou sessão da organização revogada.");
      // Endpoint-specific permissions and module guards still run after authentication.
      return roleKey;
    }
    // Disabling Chat removes only its setup requirement, after active access checks.
    const entitlements = await new PlanEntitlementService(this.prisma).getEntitlements(
      payload.tenantId,
    );
    if (entitlements.features.chat === false) return roleKey;
    const method = request.method.toUpperCase();
    const path = normalizeRequestPath(request.originalUrl || request.path);
    if (isOnboardingStatusRequest(method, path) || isTenantBootstrapRequest(method, path)) {
      return roleKey;
    }
    if (
      roleKey === "tenant_admin" &&
      !payload.impersonationSessionId &&
      isOnboardingAdministratorRequest(method, path)
    ) {
      return roleKey;
    }
    throw new ForbiddenException({
      code: "ONBOARDING_PENDING",
      message: "A configuração inicial da organização ainda não foi concluída pelo administrador.",
    });
  }

  private async verifyAccessToken(token: string) {
    try {
      return await this.auth.verifyToken(token, "JWT_SECRET");
    } catch {
      throw new UnauthorizedException("Token inválido.");
    }
  }
}

export function normalizeRequestPath(value: string) {
  const path = value.split("?", 1)[0].replace(/^\/api(?=\/|$)/, "");
  return path || "/";
}

export function isOnboardingStatusRequest(method: string, path: string) {
  return method === "GET" && path === "/onboarding/status";
}

export function isTenantBootstrapRequest(method: string, path: string) {
  return method === "GET" && (path === "/auth/me" || path === "/me");
}

/** Explicit paths only: starting/importing a WhatsApp conversation is not a shared registration. */
export function isIndependentRegistrationRequest(method: string, path: string) {
  if (!["GET", "POST", "PUT", "PATCH", "DELETE"].includes(method)) return false;
  if (
    method === "GET" &&
    (path === "/tenant/entitlements" || path === "/permissions" || path.startsWith("/locations/"))
  )
    return true;
  if (/^\/(users|roles|departments|user-invitations)(\/|$)/.test(path)) return true;
  if (/^\/company(\/|$)/.test(path)) return true;
  if (/^\/ai\/(connections|agents)(\/[^/]+)?$/.test(path)) return true;
  if (method === "POST" && /^\/ai\/agents\/[^/]+\/duplicate$/.test(path)) return true;
  if (method === "GET" && /^\/ai\/providers\/[^/]+\/models$/.test(path)) return true;
  if (/^\/(tickets|subscriptions|telemetry)(\/|$)/.test(path)) return true;
  if (
    /^\/crm\/(customers|contact-custom-fields|contact-departments|contact-profiles)(\/|$)/.test(
      path,
    )
  )
    return true;
  if (path === "/crm/contacts") return true;
  if (method === "GET" && path === "/crm/contacts/options") return true;
  if (method === "PATCH" && path === "/crm/contacts/bulk") return true;
  return (
    /^\/crm\/contacts\/[^/]+(?:\/(customer|deletion-impact))?$/.test(path) &&
    !["options", "import", "bulk", "group-contact-picker", "message-contact-picker"].includes(
      path.split("/")[3],
    )
  );
}

export function isOnboardingAdministratorRequest(method: string, path: string) {
  if (
    (method === "PATCH" && path === "/onboarding/progress") ||
    (method === "POST" && path === "/onboarding/complete")
  ) {
    return true;
  }
  if (path === "/messaging/connections") return method === "GET";
  if (path === "/messaging/connections/evolution") return method === "POST";
  if (/^\/messaging\/connections\/[^/]+\/(status|qr|qr\/current)$/.test(path))
    return method === "GET";
  if (/^\/messaging\/connections\/[^/]+\/logout$/.test(path)) return method === "PATCH";
  if (/^\/messaging\/connections\/[^/]+$/.test(path)) {
    return ["GET", "PATCH", "DELETE"].includes(method);
  }
  if (path === "/permissions") return method === "GET";
  if (path === "/roles/scope-options") return method === "GET";
  if (/^\/roles\/[^/]+\/favorite-department$/.test(path)) return method === "PATCH";
  if (path === "/roles" || /^\/roles\/[^/]+$/.test(path)) {
    return ["GET", "POST", "PATCH", "DELETE"].includes(method);
  }
  if (path === "/departments/connection-options") return method === "GET";
  if (path === "/departments" || /^\/departments\/[^/]+$/.test(path)) {
    return ["GET", "POST", "PATCH", "DELETE"].includes(method);
  }
  if (path === "/users" || /^\/users\/[^/]+$/.test(path)) {
    return ["GET", "POST", "PATCH", "DELETE"].includes(method);
  }
  if (/^\/users\/[^/]+\/(activate|deactivate)$/.test(path)) {
    return method === "PATCH";
  }
  if (path === "/user-invitations") return method === "GET" || method === "POST";
  if (/^\/user-invitations\/[^/]+\/revoke$/.test(path)) return method === "PATCH";
  if (path === "/quick-replies" || /^\/quick-replies\/[^/]+$/.test(path)) {
    return ["GET", "POST", "PATCH", "DELETE"].includes(method);
  }
  if (path === "/tags" || /^\/tags\/[^/]+$/.test(path)) {
    return ["GET", "POST", "PATCH", "DELETE"].includes(method);
  }
  return false;
}
