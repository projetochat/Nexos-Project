import { randomUUID } from "node:crypto";
import { Prisma } from "../generated/prisma";
/** Append-only audit producer. The owning command keeps commit/error semantics and actor attribution. */
export function appendPlatformAudit<T extends Prisma.PlatformAuditLogCreateArgs>(
  tx: { platformAuditLog: Pick<Prisma.TransactionClient["platformAuditLog"], "create"> },
  input: Prisma.SelectSubset<T, Prisma.PlatformAuditLogCreateArgs>,
) {
  return tx.platformAuditLog.create<T>(input);
}

/** Narrow append-only producer for shared visual Chat settings. No RETURNING or audit reads. */
export function appendChatFilterConfigurationAudit(
  tx: Pick<Prisma.TransactionClient, "$executeRaw">,
  actor: {
    userId: string;
    tenantId: string;
    platformRole: import("../generated/prisma").PlatformRole;
  },
  metadata: Prisma.InputJsonValue,
) {
  return tx.$executeRaw(
    Prisma.sql`INSERT INTO "platform_audit_logs" (id,"actorUserId","actorPlatformRole",action,"targetType","targetId","tenantId","metadataJson","createdAt") VALUES (${randomUUID()},${actor.userId},${actor.platformRole}::"PlatformRole",'chat.filter_configuration.updated','TenantChatFilterConfiguration',${actor.tenantId},${actor.tenantId},${JSON.stringify(metadata)}::jsonb,CURRENT_TIMESTAMP)`,
  );
}

/** Append-only producer for the Chat waiting monitor settings; no access to other audit records. */
export function appendChatWaitingConfigurationAudit(
  tx: Pick<Prisma.TransactionClient, "$executeRaw">,
  actor: {
    userId: string;
    tenantId: string;
    platformRole: import("../generated/prisma").PlatformRole;
  },
  metadata: Prisma.InputJsonValue,
) {
  return tx.$executeRaw(
    Prisma.sql`INSERT INTO "platform_audit_logs" (id,"actorUserId","actorPlatformRole",action,"targetType","targetId","tenantId","metadataJson","createdAt") VALUES (${randomUUID()},${actor.userId},${actor.platformRole}::"PlatformRole",'chat.waiting_configuration.updated','ChatWaitingConfiguration',${actor.tenantId},${actor.tenantId},${JSON.stringify(metadata)}::jsonb,CURRENT_TIMESTAMP)`,
  );
}
