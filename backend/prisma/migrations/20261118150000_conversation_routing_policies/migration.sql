BEGIN;

-- CreateTable
CREATE TABLE "department_routing_policies" (
    "tenantId" TEXT NOT NULL,
    "departmentId" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'free',
    "onlineOnly" BOOLEAN NOT NULL DEFAULT false,
    "cursorMembershipId" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "department_routing_policies_pkey" PRIMARY KEY ("tenantId","departmentId")
);

-- CreateTable
CREATE TABLE "department_routing_participants" (
    "tenantId" TEXT NOT NULL,
    "departmentId" TEXT NOT NULL,
    "membershipId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "department_routing_participants_pkey" PRIMARY KEY ("tenantId","departmentId","membershipId")
);

-- CreateTable
CREATE TABLE "contact_routing_preferences" (
    "tenantId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "preferredMembershipId" TEXT,
    "allowVacationSubstitution" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "contact_routing_preferences_pkey" PRIMARY KEY ("tenantId","contactId")
);

-- CreateTable
CREATE TABLE "membership_vacation_plans" (
    "tenantId" TEXT NOT NULL,
    "membershipId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3) NOT NULL,
    "substituteMembershipId" TEXT,
    "redirectNewConversations" BOOLEAN NOT NULL DEFAULT true,
    "preservePreferredSignature" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "membership_vacation_plans_pkey" PRIMARY KEY ("tenantId","membershipId")
);

-- CreateTable
CREATE TABLE "conversation_routing_states" (
    "tenantId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "preferredMembershipId" TEXT,
    "substituteMembershipId" TEXT,
    "reason" TEXT NOT NULL,
    "preservePreferredSignature" BOOLEAN NOT NULL DEFAULT false,
    "coverageStartedAt" TIMESTAMPTZ(3),
    "coverageEndsAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "conversation_routing_states_pkey" PRIMARY KEY ("tenantId","conversationId")
);

-- CreateIndex
CREATE UNIQUE INDEX "department_routing_participants_tenantId_departmentId_posit_key" ON "department_routing_participants"("tenantId", "departmentId", "position");

-- CreateIndex
CREATE INDEX "contact_routing_preferences_tenantId_preferredMembershipId_idx" ON "contact_routing_preferences"("tenantId", "preferredMembershipId");

-- CreateIndex
CREATE INDEX "membership_vacation_plans_tenantId_substituteMembershipId_idx" ON "membership_vacation_plans"("tenantId", "substituteMembershipId");

-- CreateIndex
CREATE INDEX "conversation_routing_states_tenantId_preferredMembershipId_idx" ON "conversation_routing_states"("tenantId", "preferredMembershipId");

-- CreateIndex
CREATE INDEX "conversation_routing_states_tenantId_substituteMembershipId_idx" ON "conversation_routing_states"("tenantId", "substituteMembershipId");

-- AddForeignKey
ALTER TABLE "department_routing_policies" ADD CONSTRAINT "department_routing_policies_tenantId_departmentId_fkey" FOREIGN KEY ("tenantId", "departmentId") REFERENCES "departments"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "department_routing_policies" ADD CONSTRAINT "department_routing_policies_tenantId_cursorMembershipId_fkey" FOREIGN KEY ("tenantId", "cursorMembershipId") REFERENCES "tenant_memberships"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "department_routing_participants" ADD CONSTRAINT "department_routing_participants_tenantId_departmentId_fkey" FOREIGN KEY ("tenantId", "departmentId") REFERENCES "department_routing_policies"("tenantId", "departmentId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "department_routing_participants" ADD CONSTRAINT "department_routing_participants_tenantId_membershipId_fkey" FOREIGN KEY ("tenantId", "membershipId") REFERENCES "tenant_memberships"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contact_routing_preferences" ADD CONSTRAINT "contact_routing_preferences_tenantId_contactId_fkey" FOREIGN KEY ("tenantId", "contactId") REFERENCES "contacts"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contact_routing_preferences" ADD CONSTRAINT "contact_routing_preferences_tenantId_preferredMembershipId_fkey" FOREIGN KEY ("tenantId", "preferredMembershipId") REFERENCES "tenant_memberships"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership_vacation_plans" ADD CONSTRAINT "membership_vacation_plans_tenantId_membershipId_fkey" FOREIGN KEY ("tenantId", "membershipId") REFERENCES "tenant_memberships"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "membership_vacation_plans" ADD CONSTRAINT "membership_vacation_plans_tenantId_substituteMembershipId_fkey" FOREIGN KEY ("tenantId", "substituteMembershipId") REFERENCES "tenant_memberships"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversation_routing_states" ADD CONSTRAINT "conversation_routing_states_tenantId_conversationId_fkey" FOREIGN KEY ("tenantId", "conversationId") REFERENCES "conversations"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversation_routing_states" ADD CONSTRAINT "conversation_routing_states_tenantId_preferredMembershipId_fkey" FOREIGN KEY ("tenantId", "preferredMembershipId") REFERENCES "tenant_memberships"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversation_routing_states" ADD CONSTRAINT "conversation_routing_states_tenantId_substituteMembershipI_fkey" FOREIGN KEY ("tenantId", "substituteMembershipId") REFERENCES "tenant_memberships"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Fail closed for malformed policy and coverage configuration.
ALTER TABLE "department_routing_policies" ADD CONSTRAINT "department_routing_mode_check" CHECK ("mode" IN ('free','sequential','availability','manual'));
ALTER TABLE "department_routing_policies" ADD CONSTRAINT "department_routing_version_check" CHECK ("version">0);
ALTER TABLE "department_routing_participants" ADD CONSTRAINT "department_routing_position_check" CHECK ("position">=0);
ALTER TABLE "contact_routing_preferences" ADD CONSTRAINT "contact_routing_version_check" CHECK ("version">0);
ALTER TABLE "membership_vacation_plans" ADD CONSTRAINT "membership_vacation_dates_check" CHECK ("startsAt"<="endsAt");
ALTER TABLE "membership_vacation_plans" ADD CONSTRAINT "membership_vacation_substitute_check" CHECK ("substituteMembershipId" IS NULL OR "substituteMembershipId"<>"membershipId");
ALTER TABLE "membership_vacation_plans" ADD CONSTRAINT "membership_vacation_version_check" CHECK ("version">0);
ALTER TABLE "conversation_routing_states" ADD CONSTRAINT "conversation_routing_coverage_dates_check" CHECK ("coverageStartedAt" IS NULL OR "coverageEndsAt" IS NULL OR "coverageStartedAt"<="coverageEndsAt");
ALTER TABLE "conversation_routing_states" ADD CONSTRAINT "conversation_routing_version_check" CHECK ("version">0);
ALTER TABLE "conversation_routing_states" ADD CONSTRAINT "conversation_routing_reason_check" CHECK ("reason" IN ('preferred','substitution','waiting-preferred','sequential','availability','free','manual','waiting','admin-override'));
ALTER TABLE "conversation_routing_states" ADD CONSTRAINT "conversation_routing_distinct_operators_check" CHECK ("preferredMembershipId" IS NULL OR "substituteMembershipId" IS NULL OR "preferredMembershipId"<>"substituteMembershipId");
ALTER TABLE "conversation_routing_states" ADD CONSTRAINT "conversation_routing_substitution_check" CHECK ("reason"<>'substitution' OR ("preferredMembershipId" IS NOT NULL AND "substituteMembershipId" IS NOT NULL AND "coverageStartedAt" IS NOT NULL AND "coverageEndsAt" IS NOT NULL));

CREATE TABLE "conversation_routing_history" (
 "id" TEXT NOT NULL PRIMARY KEY,
 "tenantId" TEXT NOT NULL,
 "actorMembershipId" TEXT,
 "source" TEXT NOT NULL DEFAULT 'user',
 "targetType" TEXT NOT NULL,
 "targetId" TEXT NOT NULL,
 "action" TEXT NOT NULL,
 "before" JSONB,
 "after" JSONB,
 "reason" TEXT,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "conversation_routing_history_actor_fkey" FOREIGN KEY("tenantId","actorMembershipId") REFERENCES "tenant_memberships"("tenantId","id") ON DELETE RESTRICT ON UPDATE CASCADE
);
ALTER TABLE "conversation_routing_history" ADD CONSTRAINT "conversation_routing_history_source_check" CHECK ((source='user' AND "actorMembershipId" IS NOT NULL) OR (source='system' AND "actorMembershipId" IS NULL));
CREATE INDEX "conversation_routing_history_target_idx" ON "conversation_routing_history"("tenantId","targetType","targetId","createdAt");
COMMIT;
