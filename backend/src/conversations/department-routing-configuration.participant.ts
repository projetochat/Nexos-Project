import { randomUUID } from "node:crypto";
import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { Prisma } from "../generated/prisma";
import { validateRoutingParticipants } from "./conversation-routing-validation";
import type { RoutingMode } from "./conversation-routing-policy";

type RoutingTx = Pick<Prisma.TransactionClient, "$queryRaw" | "$executeRaw">;
export type DepartmentRoutingConfiguration = {
  mode: RoutingMode;
  onlineOnly: boolean;
  participantIds: string[];
  version: number;
};
const modes: readonly string[] = ["free", "sequential", "availability", "manual"];

/** Joins the caller's transaction. Department lock serializes configuration and cursor updates. */
export async function saveDepartmentRoutingConfiguration(
  tx: RoutingTx,
  tenantId: string,
  departmentId: string,
  actorMembershipId: string,
  input: DepartmentRoutingConfiguration,
): Promise<DepartmentRoutingConfiguration> {
  if (
    !modes.includes(input.mode) ||
    typeof input.onlineOnly !== "boolean" ||
    !Array.isArray(input.participantIds) ||
    input.participantIds.length > 1000 ||
    input.participantIds.some((id) => typeof id !== "string" || !id) ||
    !Number.isSafeInteger(input.version) ||
    input.version < 0
  ) {
    throw new BadRequestException("Configuração de distribuição inválida.");
  }
  await tx.$queryRaw(Prisma.sql`SELECT id FROM tenants WHERE id=${tenantId} FOR SHARE`);
  const departments = await tx.$queryRaw<Array<{ id: string; active: boolean }>>(
    Prisma.sql`SELECT id, active FROM departments WHERE "tenantId"=${tenantId} AND id=${departmentId} FOR UPDATE`,
  );
  if (!departments[0]) throw new NotFoundException("Departamento não encontrado.");
  if (!departments[0].active) throw new BadRequestException("O departamento está inativo.");
  const actor = await tx.$queryRaw<Array<{ id: string }>>(
    Prisma.sql`SELECT m.id FROM tenant_memberships m JOIN users u ON u.id=m."userId"
      WHERE m."tenantId"=${tenantId} AND m.id=${actorMembershipId} AND m.status='ACTIVE' AND u.status='ACTIVE' FOR SHARE OF m,u`,
  );
  if (!actor[0]) throw new BadRequestException("Vínculo do operador inativo.");
  const [before] = await tx.$queryRaw<
    Array<{ mode: RoutingMode; onlineOnly: boolean; version: number }>
  >(
    Prisma.sql`SELECT mode, "onlineOnly", version FROM department_routing_policies WHERE "tenantId"=${tenantId} AND "departmentId"=${departmentId}`,
  );
  if ((before?.version ?? 0) !== input.version) {
    throw new ConflictException(
      "A distribuição foi alterada por outro usuário. Reabra o cadastro.",
    );
  }
  const previousParticipants = await tx.$queryRaw<Array<{ membershipId: string }>>(
    Prisma.sql`SELECT "membershipId" FROM department_routing_participants WHERE "tenantId"=${tenantId} AND "departmentId"=${departmentId} ORDER BY position`,
  );
  const members = input.participantIds.length
    ? await tx.$queryRaw<Array<{ id: string; active: boolean }>>(
        Prisma.sql`SELECT m.id, (m.status='ACTIVE' AND u.status='ACTIVE' AND dm.id IS NOT NULL) AS active
      FROM tenant_memberships m JOIN users u ON u.id=m."userId"
      LEFT JOIN department_memberships dm ON dm."tenantId"=m."tenantId" AND dm."membershipId"=m.id AND dm."departmentId"=${departmentId}
      WHERE m."tenantId"=${tenantId} AND m.id IN (${Prisma.join([...new Set(input.participantIds)].sort())})
      ORDER BY m.id FOR SHARE OF m, u`,
      )
    : [];
  if (input.participantIds.length) {
    // Keep department membership removals from racing the configuration commit.
    const links = await tx.$queryRaw<
      Array<{ id: string }>
    >(Prisma.sql`SELECT id FROM department_memberships
      WHERE "tenantId"=${tenantId} AND "departmentId"=${departmentId}
      AND "membershipId" IN (${Prisma.join([...new Set(input.participantIds)].sort())})
      ORDER BY "membershipId" FOR SHARE`);
    if (links.length !== new Set(input.participantIds).size) {
      throw new BadRequestException(
        "Os vínculos do departamento foram alterados. Reabra o cadastro.",
      );
    }
  }
  try {
    validateRoutingParticipants(
      tenantId,
      departmentId,
      input.participantIds,
      members.map((member) => ({
        ...member,
        tenantId,
        departmentIds: member.active ? [departmentId] : [],
      })),
    );
  } catch (error) {
    throw new BadRequestException((error as Error).message);
  }
  const version = input.version + 1;
  await tx.$executeRaw(Prisma.sql`INSERT INTO department_routing_policies
      ("tenantId","departmentId",mode,"onlineOnly",version,"updatedAt")
      VALUES (${tenantId},${departmentId},${input.mode},${input.onlineOnly},${version},NOW())
      ON CONFLICT ("tenantId","departmentId") DO UPDATE SET mode=EXCLUDED.mode,
      "onlineOnly"=EXCLUDED."onlineOnly",version=EXCLUDED.version,"updatedAt"=NOW()`);
  await tx.$executeRaw(
    Prisma.sql`DELETE FROM department_routing_participants WHERE "tenantId"=${tenantId} AND "departmentId"=${departmentId}`,
  );
  for (const [position, id] of input.participantIds.entries()) {
    await tx.$executeRaw(Prisma.sql`INSERT INTO department_routing_participants
      ("tenantId","departmentId","membershipId",position) VALUES (${tenantId},${departmentId},${id},${position})`);
  }
  const after = {
    mode: input.mode,
    onlineOnly: input.onlineOnly,
    participantIds: input.participantIds,
    version,
  };
  const previous = before
    ? { ...before, participantIds: previousParticipants.map((item) => item.membershipId) }
    : null;
  await tx.$executeRaw(Prisma.sql`INSERT INTO conversation_routing_history
    (id,"tenantId","actorMembershipId","targetType","targetId",action,"before","after")
    VALUES (${randomUUID()},${tenantId},${actorMembershipId},'department',${departmentId},'configuration',
      ${previous === null ? null : JSON.stringify(previous)}::jsonb,${JSON.stringify(after)}::jsonb)`);
  return after;
}
