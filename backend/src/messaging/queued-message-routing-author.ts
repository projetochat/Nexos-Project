import { ForbiddenException } from "@nestjs/common";
import { Prisma } from "../generated/prisma";
import { ROOT_TENANT_REGISTRY_KEY } from "../auth/root-tenant-registry";
import { effectivePermissions } from "../auth/effective-permissions";
import { roleChatScopes } from "../auth/connection-access";
import { licensedChatRoutingMembers } from "../platform/chat-routing-membership-access.participant";
import { assertRoutingSendAccess } from "../conversations/conversation-routing-access";
/** Delivery-time admission before claiming a human message. No provider side effect. */
export async function assertQueuedMessageRoutingAuthor(
  tx: Prisma.TransactionClient,
  input: { tenantId: string; conversationId: string; connectionId: string; membershipId: string },
  now = new Date(),
) {
  const deny = () =>
    new ForbiddenException("O remetente não possui mais autorização para enviar nesta conversa.");
  // Match Control lifecycle order: root registry, tenant, user, membership, role.
  // Hold admission stable until the transaction crosses the provider-outcome boundary.
  await tx.$queryRaw(
    Prisma.sql`SELECT pg_advisory_xact_lock_shared(hashtext(${ROOT_TENANT_REGISTRY_KEY}))::text`,
  );
  await tx.$queryRaw(Prisma.sql`SELECT id FROM tenants WHERE id=${input.tenantId} FOR SHARE`);
  const identity = await tx.tenantMembership.findFirst({
    where: { tenantId: input.tenantId, id: input.membershipId },
    select: { userId: true },
  });
  if (!identity) throw deny();
  await tx.$queryRaw(Prisma.sql`SELECT id FROM users WHERE id=${identity.userId} FOR SHARE`);
  const [locked] = await tx.$queryRaw<Array<{ roleId: string }>>(
    Prisma.sql`SELECT "roleId" FROM tenant_memberships WHERE "tenantId"=${input.tenantId} AND id=${input.membershipId} FOR SHARE`,
  );
  if (!locked) throw deny();
  await tx.$queryRaw(
    Prisma.sql`SELECT id FROM roles WHERE "tenantId"=${input.tenantId} AND id=${locked.roleId} FOR SHARE`,
  );
  const member = await tx.tenantMembership.findFirst({
    where: {
      tenantId: input.tenantId,
      id: input.membershipId,
      status: "ACTIVE",
      user: { status: "ACTIVE" },
      role: { active: true },
    },
    include: { role: { include: { permissions: true } } },
  });
  if (
    !member ||
    member.id !== input.membershipId ||
    !effectivePermissions(member.role).includes("messages.send")
  )
    throw deny();
  if (!(await licensedChatRoutingMembers(tx, input.tenantId, [member.id])).has(member.id))
    throw deny();
  await assertRoutingSendAccess(tx, input.tenantId, input.conversationId, input.membershipId, now);
  const conversation = await tx.conversation.findFirst({
    where: { tenantId: input.tenantId, id: input.conversationId, archivedAt: null },
    select: { connectionId: true, departmentId: true },
  });
  if (!conversation || conversation.connectionId !== input.connectionId) throw deny();
  if (
    member.role.key !== "tenant_admin" &&
    !roleChatScopes(member.role).some(
      (scope) =>
        scope.connectionId === conversation.connectionId &&
        (!conversation.departmentId ||
          scope.allDepartments === true ||
          scope.departmentIds.includes(conversation.departmentId)),
    )
  )
    throw deny();
}
