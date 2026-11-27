ALTER TABLE "ticket_dashboard_configurations" ADD COLUMN "components" JSONB;
CREATE TABLE "subscription_dashboard_configurations" (
 "tenantId" TEXT NOT NULL,
 "revision" INTEGER NOT NULL DEFAULT 1,
 "configuration" JSONB,
 "updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "subscription_dashboard_configurations_pkey" PRIMARY KEY ("tenantId"),
 CONSTRAINT "subscription_dashboard_configurations_revision_check" CHECK ("revision" >= 1),
 CONSTRAINT "subscription_dashboard_configurations_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
