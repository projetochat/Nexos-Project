import { ForbiddenException } from "@nestjs/common";
import { Prisma } from "../generated/prisma";
import type { PrismaService } from "../prisma/prisma.service";
import type { AuthenticatedUser } from "./auth.types";
export const ORIGINAL_ADMIN_PREFIX = "original_tenant_administrator:";
export type OriginalTenantAdministrator = {
  version: 1;
  tenantId: string;
  membershipId: string;
  userId: string;
};
type Reader = Pick<PrismaService, "platformSetting" | "tenantMembership">;
const denied = () =>
  new ForbiddenException("Somente o administrador original pode atribuir o perfil Administrador.");
function parse(value: unknown, tenantId: string): OriginalTenantAdministrator {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw denied();
  const row = value as Record<string, unknown>;
  if (
    Object.keys(row).sort().join(",") !== "membershipId,tenantId,userId,version" ||
    row.version !== 1 ||
    row.tenantId !== tenantId ||
    typeof row.membershipId !== "string" ||
    !row.membershipId ||
    typeof row.userId !== "string" ||
    !row.userId
  )
    throw denied();
  return row as OriginalTenantAdministrator;
}
const selection = {
  id: true,
  tenantId: true,
  userId: true,
  status: true,
  role: { select: { key: true, active: true } },
  user: { select: { status: true } },
} as const;
/** No writes and no date/email inference. A persisted marker always wins, including malformed/stale state. */
export async function readOriginalTenantAdministrator(
  db: Reader,
  tenantId: string,
): Promise<OriginalTenantAdministrator | null> {
  const saved = await db.platformSetting.findUnique({
    where: { key: ORIGINAL_ADMIN_PREFIX + tenantId },
    select: { value: true },
  });
  if (saved) {
    const marker = parse(saved.value, tenantId);
    const membership = await db.tenantMembership.findFirst({
      where: { id: marker.membershipId, tenantId, userId: marker.userId },
      select: selection,
    });
    if (!membership || membership.role.key !== "tenant_admin") throw denied();
    return marker;
  }
  const rows = await db.tenantMembership.findMany({
    where: { tenantId, role: { key: "tenant_admin" } },
    select: selection,
    take: 2,
  });
  if (
    rows.length !== 1 ||
    rows[0].status !== "ACTIVE" ||
    rows[0].user.status !== "ACTIVE" ||
    !rows[0].role.active
  )
    return null;
  return { version: 1, tenantId, membershipId: rows[0].id, userId: rows[0].userId };
}
export async function readOriginalAdministratorMembershipId(db: Reader, tenantId: string) {
  return (await readOriginalTenantAdministrator(db, tenantId))?.membershipId ?? null;
}
export async function assertOriginalAdministratorActor(
  db: Reader & Pick<PrismaService, "authSession">,
  current: AuthenticatedUser,
) {
  if (
    current.surface !== "tenant" ||
    current.portalAccessId ||
    current.impersonationSessionId ||
    current.parentSessionId ||
    !current.sid ||
    current.roleKey !== "tenant_admin"
  )
    throw denied();
  const original = await readOriginalTenantAdministrator(db, current.tenantId);
  if (
    !original ||
    original.membershipId !== current.membershipId ||
    original.userId !== current.userId
  )
    throw denied();
  const member = await db.tenantMembership.findFirst({
    where: {
      id: current.membershipId,
      tenantId: current.tenantId,
      userId: current.userId,
      status: "ACTIVE",
      user: { status: "ACTIVE" },
      role: { key: "tenant_admin", active: true },
      tenant: { status: { in: ["ACTIVE", "TRIAL"] } },
    },
    select: { id: true, tenant: { select: { authRevokedAt: true } } },
  });
  if (
    !member ||
    (member.tenant.authRevokedAt &&
      (!current.iatMs || current.iatMs < member.tenant.authRevokedAt.getTime()))
  )
    throw denied();
  if (
    !(await db.authSession.findFirst({
      where: {
        id: current.sid,
        userId: current.userId,
        tenantId: current.tenantId,
        membershipId: current.membershipId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        portalAccessId: null,
        impersonationSessionId: null,
        parentSessionId: null,
      },
      select: { id: true },
    }))
  )
    throw denied();
  return original;
}
export async function canAssignAdministratorProfile(
  db: Reader & Pick<PrismaService, "authSession">,
  current: AuthenticatedUser,
) {
  try {
    await assertOriginalAdministratorActor(db, current);
    return true;
  } catch (error) {
    if (error instanceof ForbiddenException) return false;
    throw error;
  }
}
export async function claimOriginalTenantAdministratorForMembership(
  tx: Pick<Prisma.TransactionClient, "$queryRaw">,
  tenantId: string,
  membershipId: string,
  userId: string,
) {
  try {
    const rows = await tx.$queryRaw<Array<{ marker: unknown }>>(
      Prisma.sql`SELECT public.claim_original_tenant_administrator(${tenantId},${membershipId},${userId}) AS marker`,
    );
    return parse(rows[0]?.marker, tenantId);
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "meta" in error &&
      (error as { meta?: { code?: string } }).meta?.code === "42501"
    )
      throw denied();
    throw error;
  }
}
export async function claimOriginalTenantAdministrator(
  tx: Reader & Pick<Prisma.TransactionClient, "authSession" | "$queryRaw">,
  current: AuthenticatedUser,
) {
  const original = await assertOriginalAdministratorActor(tx, current);
  return claimOriginalTenantAdministratorForMembership(
    tx,
    original.tenantId,
    original.membershipId,
    original.userId,
  );
}

/** Invitation acceptance has no actor session; revalidate the recorded original sender, never a role/date/email heuristic. */
export async function assertOriginalAdministratorInvitationSender(
  db: Reader,
  tenantId: string,
  senderMembershipId: string,
) {
  if (
    !(await db.platformSetting.findUnique({
      where: { key: ORIGINAL_ADMIN_PREFIX + tenantId },
      select: { value: true },
    }))
  )
    throw denied();
  const original = await readOriginalTenantAdministrator(db, tenantId);
  if (!original || original.membershipId !== senderMembershipId) throw denied();
  if (
    !(await db.tenantMembership.findFirst({
      where: {
        id: senderMembershipId,
        tenantId,
        userId: original.userId,
        status: "ACTIVE",
        user: { status: "ACTIVE" },
        role: { key: "tenant_admin", active: true },
        tenant: { status: { in: ["ACTIVE", "TRIAL"] } },
      },
      select: { id: true },
    }))
  )
    throw denied();
  return original;
}
