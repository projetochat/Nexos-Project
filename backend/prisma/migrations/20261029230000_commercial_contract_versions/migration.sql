ALTER TABLE "plans" ADD COLUMN "composition" JSONB, ADD COLUMN "version" INTEGER NOT NULL DEFAULT 0, ADD COLUMN "effectiveAt" TIMESTAMP(3);
ALTER TABLE "tenant_subscriptions" ADD COLUMN "compositionSnapshot" JSONB, ADD COLUMN "commercialSnapshot" JSONB, ADD COLUMN "planVersionId" TEXT, ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 0;
CREATE TABLE "plan_versions" (
 "id" TEXT NOT NULL PRIMARY KEY, "planId" TEXT NOT NULL, "number" INTEGER NOT NULL,
 "snapshot" JSONB NOT NULL, "actorUserId" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "plan_versions_planId_fkey" FOREIGN KEY ("planId") REFERENCES "plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "plan_versions_positive_number" CHECK ("number" > 0)
);
CREATE UNIQUE INDEX "plan_versions_planId_number_key" ON "plan_versions"("planId", "number");
ALTER TABLE "tenant_subscriptions" ADD CONSTRAINT "tenant_subscriptions_planVersionId_fkey" FOREIGN KEY ("planVersionId") REFERENCES "plan_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE TABLE "subscription_revisions" (
 "id" TEXT NOT NULL PRIMARY KEY, "subscriptionId" TEXT NOT NULL, "number" INTEGER NOT NULL,
 "snapshot" JSONB NOT NULL, "actorUserId" TEXT, "reason" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "subscription_revisions_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "tenant_subscriptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "subscription_revisions_positive_number" CHECK ("number" > 0)
);
CREATE UNIQUE INDEX "subscription_revisions_subscriptionId_number_key" ON "subscription_revisions"("subscriptionId", "number");
CREATE FUNCTION "reject_commercial_snapshot_mutation"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Commercial snapshots are immutable' USING ERRCODE = '23514'; END;
$$;
CREATE TRIGGER "plan_versions_immutable" BEFORE UPDATE OR DELETE ON "plan_versions" FOR EACH ROW EXECUTE FUNCTION "reject_commercial_snapshot_mutation"();
CREATE TRIGGER "subscription_revisions_immutable" BEFORE UPDATE OR DELETE ON "subscription_revisions" FOR EACH ROW EXECUTE FUNCTION "reject_commercial_snapshot_mutation"();
