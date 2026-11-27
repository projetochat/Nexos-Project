import { ForbiddenException, UnauthorizedException } from "@nestjs/common";
import type { PrismaService } from "../prisma/prisma.service";
import type { Prisma } from "../generated/prisma";
import type { AuthenticatedUser } from "./auth.types";
import { isRegisteredRootTenant } from "./root-tenant-registry";
import { CENTRAL_ACCESS, effectiveCentralPermissions } from "./central-permissions";

/** Re-read Root, session and profile on every administrative operation; never trust global role. */
export async function assertCentralAuthority(
  db: PrismaService | Prisma.TransactionClient,
  actor: AuthenticatedUser,
) {
  if (
    actor.surface !== "tenant" ||
    !actor.tenantId ||
    !actor.membershipId ||
    actor.portalAccessId ||
    actor.impersonationSessionId ||
    actor.parentSessionId
  )
    throw new ForbiddenException({ code: "CENTRAL_ROOT_SESSION_REQUIRED" });
  if (!(await isRegisteredRootTenant(db, actor.tenantId)))
    throw new ForbiddenException({ code: "CENTRAL_ROOT_REQUIRED" });
  if (!actor.sid) throw new UnauthorizedException("Sessão ausente.");
  const session = await db.authSession.findFirst({
    where: {
      id: actor.sid,
      userId: actor.userId,
      tenantId: actor.tenantId,
      membershipId: actor.membershipId,
      portalAccessId: null,
      impersonationSessionId: null,
      parentSessionId: null,
      revokedAt: null,
      expiresAt: { gt: new Date() },
    },
    select: { id: true },
  });
  if (!session) throw new UnauthorizedException("Sessão revogada ou expirada.");
  const membership = await db.tenantMembership.findFirst({
    where: {
      id: actor.membershipId,
      tenantId: actor.tenantId,
      userId: actor.userId,
      status: "ACTIVE",
      user: { status: "ACTIVE" },
      tenant: { status: { in: ["ACTIVE", "TRIAL"] } },
      role: { active: true, key: { not: "customer_portal" } },
    },
    select: {
      id: true,
      roleId: true,
      tenant: { select: { authRevokedAt: true } },
      role: {
        select: {
          id: true,
          key: true,
          active: true,
          permissions: { select: { permissionId: true } },
        },
      },
    },
  });
  if (!membership || !membership.role.active || membership.role.key === "customer_portal")
    throw new UnauthorizedException("Vínculo ou perfil inativo.");
  if (
    membership.tenant.authRevokedAt &&
    (!actor.iatMs || actor.iatMs < membership.tenant.authRevokedAt.getTime())
  )
    throw new UnauthorizedException("Sessão revogada.");
  const permissions = effectiveCentralPermissions(membership.role, true);
  if (!permissions.includes(CENTRAL_ACCESS))
    throw new ForbiddenException({ code: "CENTRAL_PERMISSION_DENIED" });
  return { membership, permissions, centralPermissions: permissions };
}
