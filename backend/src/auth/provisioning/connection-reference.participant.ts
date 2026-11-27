import type { Prisma } from "../../generated/prisma";

/** Domain-owned connection reference cleanup; participates in the existing caller transaction. */
export async function removeConnectionFromRoleMetadata(
  tx: { role: Pick<Prisma.TransactionClient["role"], "findMany" | "update"> },
  tenantId: string,
  connectionId: string,
) {
  const roles = await tx.role.findMany({
    where: { tenantId },
    select: { id: true, metadata: true },
  });
  for (const role of roles) {
    if (!role.metadata || typeof role.metadata !== "object" || Array.isArray(role.metadata))
      continue;
    const metadata = { ...(role.metadata as Prisma.JsonObject) };
    let changed = false;
    if (Array.isArray(metadata.connectionIds)) {
      const connectionIds = metadata.connectionIds.filter((item) => item !== connectionId);
      changed ||= connectionIds.length !== metadata.connectionIds.length;
      metadata.connectionIds = connectionIds;
    }
    if (Array.isArray(metadata.chatScopes)) {
      const chatScopes = metadata.chatScopes.filter(
        (item) =>
          !item ||
          typeof item !== "object" ||
          Array.isArray(item) ||
          (item as Prisma.JsonObject).connectionId !== connectionId,
      );
      changed ||= chatScopes.length !== metadata.chatScopes.length;
      metadata.chatScopes = chatScopes;
    }
    if (changed) {
      await tx.role.update({ where: { id: role.id }, data: { metadata } });
    }
  }
}
