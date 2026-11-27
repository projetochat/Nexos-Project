ALTER TABLE "auth_sessions" ADD COLUMN "parentSessionId" TEXT;
CREATE INDEX "auth_sessions_parentSessionId_idx" ON "auth_sessions"("parentSessionId");
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_parentSessionId_fkey"
  FOREIGN KEY ("parentSessionId") REFERENCES "auth_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_parent_context_check"
  CHECK ("parentSessionId" IS NULL OR (
    "tenantId" IS NOT NULL AND "membershipId" IS NOT NULL
    AND "portalAccessId" IS NULL AND "impersonationSessionId" IS NULL
    AND "parentSessionId" <> "id"
  ));
