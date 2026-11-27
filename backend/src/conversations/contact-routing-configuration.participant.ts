import { randomUUID } from "node:crypto";
import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { Prisma } from "../generated/prisma";
type Tx = Pick<Prisma.TransactionClient, "$queryRaw" | "$executeRaw">;
export type ContactRoutingConfiguration = {
  preferredMembershipId: string | null;
  allowVacationSubstitution: boolean;
  version: number;
};
/** Contact lock coordinates rule changes with first conversation creation; no reassignment here. */
export async function saveContactRoutingConfiguration(
  tx: Tx,
  tenantId: string,
  contactId: string,
  actorId: string,
  input: Omit<ContactRoutingConfiguration, "allowVacationSubstitution"> & {
    allowVacationSubstitution?: boolean;
  },
) {
  if (
    !Number.isSafeInteger(input.version) ||
    input.version < 0 ||
    (input.preferredMembershipId !== null &&
      (typeof input.preferredMembershipId !== "string" || !input.preferredMembershipId))
  )
    throw new BadRequestException("Regra de atendimento inválida.");
  await tx.$queryRaw(Prisma.sql`SELECT id FROM tenants WHERE id=${tenantId} FOR SHARE`);
  const contacts = await tx.$queryRaw<Array<{ id: string }>>(
    Prisma.sql`SELECT id FROM contacts WHERE "tenantId"=${tenantId} AND id=${contactId} AND "archivedAt" IS NULL FOR UPDATE`,
  );
  if (!contacts.length) throw new NotFoundException("Contato não encontrado.");
  const actors = await tx.$queryRaw<
    Array<{ id: string }>
  >(Prisma.sql`SELECT m.id FROM tenant_memberships m JOIN users u ON u.id=m."userId"
    WHERE m."tenantId"=${tenantId} AND m.id=${actorId} AND m.status='ACTIVE' AND u.status='ACTIVE' FOR SHARE OF m,u`);
  if (!actors.length) throw new BadRequestException("Vínculo do operador inativo.");
  const [previous] = await tx.$queryRaw<Array<ContactRoutingConfiguration>>(
    Prisma.sql`SELECT "preferredMembershipId","allowVacationSubstitution",version FROM contact_routing_preferences WHERE "tenantId"=${tenantId} AND "contactId"=${contactId}`,
  );
  if ((previous?.version ?? 0) !== input.version)
    throw new ConflictException("A regra foi alterada por outro usuário. Reabra o cadastro.");
  if (input.preferredMembershipId) {
    const members = await tx.$queryRaw<
      Array<{ id: string }>
    >(Prisma.sql`SELECT m.id FROM tenant_memberships m JOIN users u ON u.id=m."userId" JOIN roles r ON r.id=m."roleId" AND r."tenantId"=m."tenantId"
      WHERE m."tenantId"=${tenantId} AND m.id=${input.preferredMembershipId} AND m.status='ACTIVE' AND u.status='ACTIVE' AND r.active=true
      AND (r.key='tenant_admin' OR EXISTS (SELECT 1 FROM role_permissions p WHERE p."roleId"=r.id AND p."permissionId"='messages.send')) FOR SHARE OF m,u,r`);
    if (!members.length)
      throw new BadRequestException(
        "Selecione um atendente ativo desta empresa com permissão de atendimento.",
      );
  }
  // Retain the row/version when clearing preference to reject stale edits (ABA).
  const after = {
    ...input,
    allowVacationSubstitution: Boolean(input.preferredMembershipId),
    version: input.version + 1,
  };
  await tx.$executeRaw(Prisma.sql`INSERT INTO contact_routing_preferences ("tenantId","contactId","preferredMembershipId","allowVacationSubstitution",version,"updatedAt")
    VALUES (${tenantId},${contactId},${after.preferredMembershipId},${after.allowVacationSubstitution},${after.version},NOW())
    ON CONFLICT ("tenantId","contactId") DO UPDATE SET "preferredMembershipId"=EXCLUDED."preferredMembershipId","allowVacationSubstitution"=EXCLUDED."allowVacationSubstitution",version=EXCLUDED.version,"updatedAt"=NOW()`);
  await tx.$executeRaw(Prisma.sql`INSERT INTO conversation_routing_history (id,"tenantId","actorMembershipId","targetType","targetId",action,"before","after")
    VALUES (${randomUUID()},${tenantId},${actorId},'contact',${contactId},'configuration',${previous ? JSON.stringify(previous) : null}::jsonb,${JSON.stringify(after)}::jsonb)`);
  return after;
}
