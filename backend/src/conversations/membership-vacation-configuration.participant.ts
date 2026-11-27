import { randomUUID } from "node:crypto";
import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { Prisma } from "../generated/prisma";
import { validateVacationCoverage } from "./conversation-routing-validation";
type Tx = Pick<Prisma.TransactionClient, "$queryRaw" | "$executeRaw">;
export type VacationConfiguration = {
  enabled: boolean;
  startsAt: Date | null;
  endsAt: Date | null;
  substituteMembershipId: string | null;
  redirectNewConversations: boolean;
  preservePreferredSignature: boolean;
  version: number;
};
/** Tenant lock serializes vacation graph edits and matches Identity's membership update order. */
export async function saveMembershipVacationConfiguration(
  tx: Tx,
  tenantId: string,
  membershipId: string,
  actorId: string,
  input: VacationConfiguration,
) {
  if (
    !Number.isSafeInteger(input.version) ||
    input.version < 0 ||
    typeof input.enabled !== "boolean" ||
    typeof input.redirectNewConversations !== "boolean" ||
    typeof input.preservePreferredSignature !== "boolean"
  )
    throw new BadRequestException("Configuração de férias inválida.");
  await tx.$queryRaw(Prisma.sql`SELECT id FROM tenants WHERE id=${tenantId} FOR UPDATE`);
  const owner = await tx.$queryRaw<Array<{ id: string }>>(
    Prisma.sql`SELECT id FROM tenant_memberships WHERE "tenantId"=${tenantId} AND id=${membershipId} FOR UPDATE`,
  );
  if (!owner.length) throw new NotFoundException("Atendente não encontrado.");
  const actors = await tx.$queryRaw<
    Array<{ id: string }>
  >(Prisma.sql`SELECT m.id FROM tenant_memberships m JOIN users u ON u.id=m."userId"
    WHERE m."tenantId"=${tenantId} AND m.id=${actorId} AND m.status='ACTIVE' AND u.status='ACTIVE' FOR SHARE OF m,u`);
  if (!actors.length) throw new BadRequestException("Vínculo do operador inativo.");
  const [previous] = await tx.$queryRaw<Array<VacationConfiguration>>(
    Prisma.sql`SELECT enabled,"startsAt","endsAt","substituteMembershipId","redirectNewConversations","preservePreferredSignature",version FROM membership_vacation_plans WHERE "tenantId"=${tenantId} AND "membershipId"=${membershipId}`,
  );
  if ((previous?.version ?? 0) !== input.version)
    throw new ConflictException("O modo férias foi alterado por outro usuário. Reabra o cadastro.");
  const ids = [
    ...new Set([
      membershipId,
      ...(input.substituteMembershipId ? [input.substituteMembershipId] : []),
    ]),
  ].sort();
  const members = await tx.$queryRaw<
    Array<{ id: string; active: boolean }>
  >(Prisma.sql`SELECT m.id,(m.status='ACTIVE' AND u.status='ACTIVE' AND r.active=true AND (r.key='tenant_admin' OR EXISTS(SELECT 1 FROM role_permissions p WHERE p."roleId"=r.id AND p."permissionId"='messages.send'))) AS active
    FROM tenant_memberships m JOIN users u ON u.id=m."userId" JOIN roles r ON r."tenantId"=m."tenantId" AND r.id=m."roleId"
    WHERE m."tenantId"=${tenantId} AND m.id IN (${Prisma.join(ids)}) ORDER BY m.id FOR SHARE OF m,u,r`);
  try {
    validateVacationCoverage(
      tenantId,
      membershipId,
      {
        enabled: input.enabled,
        startsAt: input.startsAt?.getTime() ?? NaN,
        endsAt: input.endsAt?.getTime() ?? NaN,
        substituteMembershipId: input.substituteMembershipId,
      },
      members.map((member) => ({ ...member, tenantId, departmentIds: [] })),
    );
  } catch (error) {
    throw new BadRequestException((error as Error).message);
  }
  if (input.enabled) {
    // A substitute away during any part of the owner's period cannot resolve coverage.
    const overlaps = await tx.$queryRaw<
      Array<{ membershipId: string }>
    >(Prisma.sql`SELECT "membershipId" FROM membership_vacation_plans WHERE "tenantId"=${tenantId} AND enabled=true
      AND "membershipId"=${input.substituteMembershipId} AND "startsAt"<=${input.endsAt} AND "endsAt">=${input.startsAt}`);
    const coveredOwners = await tx.$queryRaw<
      Array<{ membershipId: string }>
    >(Prisma.sql`SELECT "membershipId" FROM membership_vacation_plans WHERE "tenantId"=${tenantId} AND enabled=true
      AND "substituteMembershipId"=${membershipId} AND "startsAt"<=${input.endsAt} AND "endsAt">=${input.startsAt} AND "membershipId"<>${membershipId}`);
    if (overlaps.length || coveredOwners.length)
      throw new BadRequestException(
        "O período coincide com outra cobertura de férias. Selecione um suplente disponível.",
      );
  }
  // A disabled new plan has no dates; don't invent a vacation period to satisfy storage.
  if (!previous && !input.enabled) return { ...input, version: 0 };
  const after = input.enabled
    ? { ...input, redirectNewConversations: true, version: input.version + 1 }
    : { ...previous!, enabled: false, version: input.version + 1 };
  await tx.$executeRaw(Prisma.sql`INSERT INTO membership_vacation_plans ("tenantId","membershipId",enabled,"startsAt","endsAt","substituteMembershipId","redirectNewConversations","preservePreferredSignature",version,"updatedAt")
    VALUES (${tenantId},${membershipId},${after.enabled},${after.startsAt},${after.endsAt},${after.substituteMembershipId},${after.redirectNewConversations},${after.preservePreferredSignature},${after.version},NOW())
    ON CONFLICT ("tenantId","membershipId") DO UPDATE SET enabled=EXCLUDED.enabled,"startsAt"=EXCLUDED."startsAt","endsAt"=EXCLUDED."endsAt","substituteMembershipId"=EXCLUDED."substituteMembershipId","redirectNewConversations"=EXCLUDED."redirectNewConversations","preservePreferredSignature"=EXCLUDED."preservePreferredSignature",version=EXCLUDED.version,"updatedAt"=NOW()`);
  await tx.$executeRaw(Prisma.sql`INSERT INTO conversation_routing_history (id,"tenantId","actorMembershipId","targetType","targetId",action,"before","after")
    VALUES (${randomUUID()},${tenantId},${actorId},'membership',${membershipId},'vacation',${previous ? JSON.stringify(previous) : null}::jsonb,${JSON.stringify(after)}::jsonb)`);
  return after;
}
