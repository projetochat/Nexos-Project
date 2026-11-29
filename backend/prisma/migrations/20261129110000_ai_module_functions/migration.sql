-- Keep all existing agents and their legacy ticket-draft bindings intact.
ALTER TABLE "ai_agents" ADD COLUMN "functionality" TEXT NOT NULL DEFAULT 'SUMMARY',
  ADD COLUMN "settings_json" JSONB,
  ADD COLUMN "configured_by_membership_id" TEXT;
UPDATE "ai_agents" SET "functionality" = CASE
  WHEN upper("module") = 'CHAT' AND "behavior" = 'COPILOT' THEN 'COPILOT'
  WHEN upper("module") = 'CHAT' AND "behavior" = 'ATTENDANT' THEN 'ATTENDANT'
  WHEN upper("module") = 'CHAT' THEN 'SUGGESTION'
  ELSE 'SUMMARY' END;
CREATE INDEX "ai_agents_tenant_module_function_idx" ON "ai_agents" ("tenantId", "module", "functionality");

CREATE TABLE "ai_conversation_controls" (
  "tenantId" TEXT NOT NULL, "conversationId" TEXT NOT NULL,
  "controller" TEXT NOT NULL DEFAULT 'HUMAN', "revision" INTEGER NOT NULL DEFAULT 0,
  "agentId" TEXT, "actorMembershipId" TEXT, "automaticSuspended" BOOLEAN NOT NULL DEFAULT false,
  "lastProcessedMessageId" TEXT, "idleAttemptMessageId" TEXT,
  "respondImmediately" BOOLEAN NOT NULL DEFAULT false,
  "failureCount" INTEGER NOT NULL DEFAULT 0, "nextAttemptAt" TIMESTAMP(3),
  "pendingToken" TEXT, "pendingUntil" TIMESTAMP(3), "alertJson" JSONB,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  PRIMARY KEY ("tenantId", "conversationId"),
  CONSTRAINT "ai_control_conversation_fk" FOREIGN KEY ("tenantId", "conversationId")
    REFERENCES "conversations" ("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);
