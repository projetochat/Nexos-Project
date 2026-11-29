CREATE TABLE "native_calls" (
 "id" TEXT NOT NULL, "tenantId" TEXT NOT NULL, "conversationId" TEXT NOT NULL,
 "contactId" TEXT NOT NULL, "hostMembershipId" TEXT NOT NULL, "hostSessionId" TEXT NOT NULL,
 "hostName" TEXT NOT NULL, "guestName" TEXT NOT NULL, "mode" TEXT NOT NULL,
 "status" TEXT NOT NULL DEFAULT 'WAITING', "inviteTokenHash" TEXT NOT NULL, "guestTokenHash" TEXT,
 "inviteExpiresAt" TIMESTAMP(3) NOT NULL, "expiresAt" TIMESTAMP(3) NOT NULL,
 "inviteMessageId" TEXT, "inviteLoggedAt" TIMESTAMP(3),
 "hostJoinedAt" TIMESTAMP(3), "guestJoinedAt" TIMESTAMP(3), "hostSeenAt" TIMESTAMP(3), "guestSeenAt" TIMESTAMP(3),
 "startedAt" TIMESTAMP(3), "endedAt" TIMESTAMP(3), "endReason" TEXT,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "native_calls_pkey" PRIMARY KEY("id"),
 CONSTRAINT "native_calls_mode_check" CHECK("mode" IN ('AUDIO','VIDEO')),
 CONSTRAINT "native_calls_status_check" CHECK("status" IN ('WAITING','IN_PROGRESS','ENDED','CANCELLED','MISSED')),
 CONSTRAINT "native_calls_conversation_fkey" FOREIGN KEY("tenantId","conversationId") REFERENCES "conversations"("tenantId","id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "native_calls_tenantId_id_key" ON "native_calls"("tenantId","id");
CREATE UNIQUE INDEX "native_calls_inviteTokenHash_key" ON "native_calls"("inviteTokenHash");
CREATE UNIQUE INDEX "native_calls_guestTokenHash_key" ON "native_calls"("guestTokenHash");
CREATE UNIQUE INDEX "native_calls_one_active_conversation" ON "native_calls"("tenantId","conversationId") WHERE "endedAt" IS NULL;
CREATE INDEX "native_calls_tenantId_conversationId_createdAt_idx" ON "native_calls"("tenantId","conversationId","createdAt");
CREATE INDEX "native_calls_endedAt_expiresAt_idx" ON "native_calls"("endedAt","expiresAt");
CREATE TABLE "native_call_signals" (
 "id" TEXT NOT NULL, "position" INTEGER NOT NULL, "tenantId" TEXT NOT NULL, "callId" TEXT NOT NULL,
 "sender" TEXT NOT NULL, "payload" JSONB NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "native_call_signals_pkey" PRIMARY KEY("id"),
 CONSTRAINT "native_call_signals_sender_check" CHECK("sender" IN ('HOST','GUEST')),
 CONSTRAINT "native_call_signals_call_fkey" FOREIGN KEY("tenantId","callId") REFERENCES "native_calls"("tenantId","id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "native_call_signals_tenantId_callId_position_key" ON "native_call_signals"("tenantId","callId","position");
