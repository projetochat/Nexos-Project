ALTER TABLE "tenant_memberships" ADD COLUMN "last_access_at" TIMESTAMPTZ(3);
-- Backfill only successful logins/own root contexts of the matching tenant and identity.
UPDATE "tenant_memberships" AS membership
SET "last_access_at" = latest.access_at
FROM (
  SELECT "tenantId", "actorUserId", MAX("createdAt" AT TIME ZONE 'UTC') AS access_at
  FROM "platform_audit_logs"
  WHERE action IN ('auth.tenant.login', 'auth.root.operational_context')
    AND "impersonationSessionId" IS NULL
  GROUP BY "tenantId", "actorUserId"
) AS latest
WHERE membership."tenantId" = latest."tenantId" AND membership."userId" = latest."actorUserId";
