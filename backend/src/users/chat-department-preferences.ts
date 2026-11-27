import { BadRequestException, ForbiddenException } from "@nestjs/common";
import type { AuthenticatedUser } from "../auth/auth.types";
import {
  departmentForConnectionAccess,
  roleChatDepartmentIds,
  roleChatScopes,
  roleConnectionIds,
} from "../auth/connection-access";
import { Prisma } from "../generated/prisma";

export function assertOwnChatPreferences(current: AuthenticatedUser) {
  if (current.portalAccessId || current.impersonationSessionId || current.parentSessionId)
    throw new ForbiddenException(
      "As preferências devem ser configuradas na própria sessão do atendente.",
    );
}

export function parseChatDepartmentPreferences(
  body: unknown,
): Array<{ connectionId: string; departmentId: string }> {
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    Object.keys(body).some((key) => key !== "preferences")
  )
    throw new BadRequestException("Informe as preferências de departamentos.");
  const values = (body as { preferences?: unknown }).preferences;
  const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
  if (!Array.isArray(values) || values.length > 500)
    throw new BadRequestException("Preferências inválidas.");
  // Department IDs are opaque: the provisioned Atendimento department uses a
  // legacy tenant-id:atendimento key. Existence and authorization are checked
  // against the current tenant below, never inferred from the ID format.
  const validDepartmentId = (value: unknown): value is string =>
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 200 &&
    value.trim() === value &&
    ![...value].some(
      (character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
    );
  const seen = new Set<string>();
  return values.map((item) => {
    if (
      !item ||
      typeof item !== "object" ||
      Array.isArray(item) ||
      Object.keys(item).some((key) => key !== "connectionId" && key !== "departmentId") ||
      !uuid.test(item.connectionId) ||
      !validDepartmentId(item.departmentId) ||
      seen.has(item.connectionId)
    )
      throw new BadRequestException("Selecione somente um departamento válido por instância.");
    seen.add(item.connectionId);
    return { connectionId: item.connectionId as string, departmentId: item.departmentId as string };
  });
}

export async function ownChatPreferenceOptions(
  tx: Prisma.TransactionClient,
  current: AuthenticatedUser,
) {
  assertOwnChatPreferences(current);
  // Lock the membership and role used for validation through the entire write transaction.
  await tx.$queryRaw(Prisma.sql`SELECT id FROM tenants WHERE id=${current.tenantId} FOR SHARE`);
  const locked = await tx.$queryRaw<Array<{ id: string }>>(
    Prisma.sql`SELECT m.id FROM tenant_memberships m JOIN roles r ON r.id=m."roleId" AND r."tenantId"=m."tenantId" JOIN users u ON u.id=m."userId" WHERE m.id=${current.membershipId} AND m."tenantId"=${current.tenantId} AND m."userId"=${current.userId} AND m.status='ACTIVE' AND u.status='ACTIVE' AND r.active=true FOR SHARE OF m,r,u`,
  );
  if (!locked.length) throw new ForbiddenException("Vínculo de atendente indisponível.");
  const membership = await tx.tenantMembership.findFirstOrThrow({
    where: { id: current.membershipId, tenantId: current.tenantId, userId: current.userId },
    include: { role: true },
  });
  const role = membership.role;
  const actor = {
    ...current,
    roleKey: role.key,
    connectionIds: roleConnectionIds(role),
    chatDepartmentIds: roleChatDepartmentIds(role),
    chatScopes: roleChatScopes(role),
  };
  const connections = await tx.messagingConnection.findMany({
    where: {
      tenantId: current.tenantId,
      archivedAt: null,
      ...(actor.connectionIds === null ? {} : { id: { in: actor.connectionIds } }),
    },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  const departments = await tx.department.findMany({
    where: {
      tenantId: current.tenantId,
      active: true,
      ...(actor.chatDepartmentIds === null ? {} : { id: { in: actor.chatDepartmentIds } }),
    },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  const preferences = await tx.membershipChatDepartmentPreference.findMany({
    where: { tenantId: current.tenantId, membershipId: current.membershipId },
    select: { connectionId: true, departmentId: true },
  });
  return connections.map((connection) => {
    const permitted = departmentForConnectionAccess(actor, connection.id);
    const ids = (permitted.id as { in?: string[] } | undefined)?.in;
    const options = departments.filter((department) => !ids || ids.includes(department.id));
    const stored = preferences.find(
      (preference) => preference.connectionId === connection.id,
    )?.departmentId;
    return {
      ...connection,
      departments: options,
      favoriteDepartmentId: options.some((department) => department.id === stored) ? stored! : null,
    };
  });
}
